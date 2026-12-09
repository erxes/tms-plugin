import { useEffect, useMemo, useRef, useState } from 'react';
import { useFetcher } from 'react-router';
import type { Answer } from './actions.server.ts';
import {
  type ContactForm,
  contactMissing,
  type FieldProblems,
  missingIn,
  sentOf,
  travellersFor,
} from './forms.ts';
import type { Counts } from './jar.server.ts';
import type { CheckoutPage } from './page.server.ts';
import type { QuoteView } from './views.server.ts';

const JSON_POST = { method: 'post', encType: 'application/json' } as const;

/** What the visitor typed, kept while they move between the steps. */
const useForm = (page: CheckoutPage) => {
  const draft = page.resume?.draft ?? null;

  const [counts, setCountsOnly] = useState<Counts>(
    page.resume?.counts ?? {
      adults: Math.max(1, Math.min(page.tour.minGroupSize, page.departure.seats)),
      children: 0,
      infants: 0,
    },
  );

  const [travellers, setTravellers] = useState(() => travellersFor(counts, [], draft));

  const [contact, setContact] = useState<ContactForm>(
    draft?.contact ?? { name: '', email: '', phone: '' },
  );

  const [travelling, setTravelling] = useState(draft?.travelling ?? false);
  const [notes, setNotes] = useState('');

  const setCounts = (next: Counts) => {
    setCountsOnly(next);
    setTravellers((before) => travellersFor(next, before, draft));
  };

  return {
    counts,
    setCounts,
    travellers,
    setTravellers,
    contact,
    setContact,
    travelling,
    setTravelling,
    notes,
    setNotes,
  };
};

const quoteIn = (answer: Answer | undefined) =>
  answer && 'quote' in answer ? answer.quote : undefined;

/** The newest of the prices TMS gave: each answer carries the time it was priced. */
const newest = (quotes: (QuoteView | undefined)[]) =>
  quotes
    .filter((quote): quote is QuoteView => quote !== undefined)
    .toSorted((a, b) => b.quotedAt.localeCompare(a.quotedAt))[0] ?? null;

type Form = ReturnType<typeof useForm>;

const draftBody = (form: Pick<Form, 'travellers' | 'contact' | 'travelling'>) => ({
  intent: 'draft',
  draft: {
    travellers: form.travellers.map(({ firstName, lastName, singleRoom }) => ({
      firstName,
      lastName,
      singleRoom,
    })),
    contact: form.contact,
    travelling: form.travelling,
  },
});

const bookBody = (form: Form, acceptedTotal: number) => ({
  intent: 'book',
  form: {
    travellers: form.travellers.map(sentOf),
    contact: form.contact,
    travelling: form.travelling,
    notes: form.notes,
    acceptedTotal,
  },
});

/** How long typing pauses before the names and contact are kept in the sealed cookie. */
const KEEP_AFTER_MS = 700;

/**
 * Keeps what was typed on the names and contact steps in the sealed checkout cookie, a moment
 * after typing stops, so a reload or a lost tab comes back to it. Only those two steps save: none
 * runs while TMS books, so a late save can't put back a checkout the booking ended. Passports,
 * birth dates and a traveller's own contact are not in the draft; they stay in the page.
 */
const useKeptDraft = (
  { travellers, contact, travelling }: Form,
  step: number,
  submit: ReturnType<typeof useFetcher<Answer>>['submit'],
) => {
  const body = useMemo(
    () => draftBody({ travellers, contact, travelling }),
    [travellers, contact, travelling],
  );

  // What the cookie holds already: what the page opened with, then each save.
  const [opened] = useState(() => JSON.stringify(body));
  const kept = useRef(opened);

  useEffect(() => {
    const typed = JSON.stringify(body);

    if ((step !== 2 && step !== 3) || typed === kept.current) return undefined;

    const timer = setTimeout(() => {
      kept.current = typed;
      void submit(body, JSON_POST);
    }, KEEP_AFTER_MS);

    return () => clearTimeout(timer);
  }, [body, step, submit]);
};

/** What TMS answered so far: the seats held, the newest price, and why a step stopped. */
const useAnswers = (page: CheckoutPage, expiredAt: string | null) => {
  const preparing = useFetcher<Answer>();
  const holding = useFetcher<Answer>();
  const pricing = useFetcher<Answer>();

  const held =
    holding.data && 'hold' in holding.data ? holding.data.hold : (page.resume?.hold ?? null);

  // One booking answer per hold: seats held again start with no refusal from the last time.
  const booking = useFetcher<Answer>({
    key: `book:${page.departure.id}:${held?.expiresAt ?? 'none'}`,
  });

  const holdRefused = holding.data?.ok === false ? holding.data : null;
  const priceRefused = pricing.data?.ok === false ? pricing.data : null;
  const bookRefused = booking.data?.ok === false ? booking.data : null;
  const lost = bookRefused?.problem === 'holdExpired';
  const quote = newest([quoteIn(holding.data), quoteIn(pricing.data), quoteIn(booking.data)]);
  const changed = bookRefused?.problem === 'priceChanged' && quote === bookRefused.quote;

  return {
    preparing,
    holding,
    pricing,
    booking,
    held,
    holdRefused,
    priceRefused,
    quote,
    changed,
    expired: Boolean(
      held && (!held.live || expiredAt === held.expiresAt || lost) && holding.state === 'idle',
    ),
    bookRefused: bookRefused && !changed && !lost ? bookRefused : null,
    fields: bookRefused?.fields,
  };
};

/**
 * The checkout in the page: the step shown, what was typed, and TMS's answers through the page's
 * action. Each step's answer comes from TMS; the page only moves between steps.
 */
export const useCheckout = (page: CheckoutPage) => {
  const form = useForm(page);
  const saving = useFetcher<Answer>();

  // Seats still held come back at the names, or at the contact once every name is in.
  const [wanted, setWanted] = useState(() => {
    if (!page.resume?.hold?.live) return 1;

    const named =
      page.resume.draft && !Object.keys(missingIn(form.travellers, page.rules.details)).length;

    return named ? 3 : 2;
  });

  const [problems, setProblems] = useState<FieldProblems>({});
  const [expiredAt, setExpiredAt] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const answers = useAnswers(page, expiredAt);
  const { preparing, holding, pricing, booking, held, quote } = answers;

  // The cookie keeps this group's hold key first; then the hold. A hold whose answer was lost is
  // asked for again under the same key, and TMS gives back the seats it held the first time.
  const holdSeats = async (counts: Counts) => {
    await preparing.submit({ intent: 'prepare', counts }, JSON_POST);
    await holding.submit({ intent: 'hold', counts }, JSON_POST);
  };

  const hold = () => {
    setWanted((now) => Math.max(now, 2));
    setExpiredAt(null);
    void holdSeats(form.counts);
  };

  const singleRooms = () => form.travellers.map((traveller) => traveller.singleRoom);

  const requote = () =>
    void pricing.submit({ intent: 'quote', singleRooms: singleRooms() }, JSON_POST);

  /**
   * On to `next` when the step's fields are filled; else the fields say what they lack, and the
   * first of them takes focus, so a keyboard or screen reader lands on it.
   */
  const advance = (found: FieldProblems, next: number) => {
    setProblems(found);

    if (Object.keys(found).length) {
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('main [aria-invalid="true"]')?.focus(),
      );

      return;
    }

    void saving.submit(draftBody(form), JSON_POST);
    setWanted(next);

    if (next === 4) requote();
  };

  const book = () => {
    if (!quote) return;

    setAccepted(false);
    void booking.submit(bookBody(form, quote.total), JSON_POST);
  };

  const step = !held || answers.holdRefused ? 1 : wanted;
  useKeptDraft(form, step, saving.submit);

  return {
    form,
    step,
    held,
    expired: answers.expired,
    quote,
    changed: answers.changed,
    accepted,
    setAccepted,
    problems: { ...problems, ...answers.fields },
    holdProblem: answers.holdRefused?.problem ?? null,
    seatsLeft: answers.holdRefused?.seats,
    bookProblem: answers.bookRefused?.problem ?? null,
    priceProblem: answers.priceRefused?.problem ?? null,
    busy: {
      holding: preparing.state !== 'idle' || holding.state !== 'idle',
      pricing: pricing.state !== 'idle',
      booking: booking.state !== 'idle',
    },
    hold,
    requote,
    back: () => setWanted((now) => Math.max(1, now - 1)),
    onExpired: () => setExpiredAt(held?.expiresAt ?? null),
    toContact: () => advance(missingIn(form.travellers, page.rules.details), 3),
    toReview: () => advance(contactMissing(form.contact, form.travelling), 4),
    book,
  };
};
