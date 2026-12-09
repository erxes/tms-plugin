import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFetcher } from 'react-router';
import { Button } from '../ui/button.tsx';
import { CountsStep } from './CountsStep.tsx';
import { ContactStep, TravellersStep } from './DetailSteps.tsx';
import { HoldBar } from './HoldBar.tsx';
import { PriceTag } from '../tours/PriceTag.tsx';
import type { Answer } from './actions.server.ts';
import type { CheckoutPage } from './page.server.ts';
import { PriceSummary } from './PriceSummary.tsx';
import { ProblemNote } from './ProblemNote.tsx';
import { Recover } from './Recover.tsx';
import { ReviewStep } from './ReviewStep.tsx';
import { STEPS, Steps } from './Steps.tsx';
import { useCheckout } from './useCheckout.ts';

type Run = ReturnType<typeof useCheckout>;

/**
 * Gives the held seats back and returns to the tour. When that gets no answer the page says so:
 * the seats go back on sale anyway when the hold ends.
 */
const LetGo = ({ tourId }: { tourId: string }) => {
  const { t } = useTranslation();
  const fetcher = useFetcher<Answer>();

  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="self-start"
        disabled={fetcher.state !== 'idle'}
        onClick={() =>
          void fetcher.submit(
            { intent: 'release', tourId },
            { method: 'post', encType: 'application/json' },
          )
        }
      >
        {t('Cancel and give the seats back')}
      </Button>
      {fetcher.state === 'idle' && fetcher.data?.ok === false && (
        <output className="text-xs text-muted">
          {t('The seats couldn’t be given back just now. They go back on sale when the hold ends.')}
        </output>
      )}
    </div>
  );
};

/**
 * Until TMS prices the group: the price the date is published from, said to be a starting price.
 * The group's own total comes once the seats are held, and the review shows it before booking.
 */
const PublishedPrice = ({ price }: { price: CheckoutPage['departure']['price'] }) => {
  const { t } = useTranslation();

  if (price?.kind !== 'amount') return null;

  return (
    <div className="flex flex-col gap-2 border-t border-line pt-4">
      <PriceTag price={price} />
      <p className="text-xs text-muted">
        {t('Not the final total. Your group’s exact total is worked out when your seats are held.')}
      </p>
    </div>
  );
};

/**
 * The step's heading, which takes the focus when the step changes (as a new page's would), not
 * when the page first opens.
 */
const StepHeading = ({ step }: { step: number }) => {
  const { t } = useTranslation();
  const opened = useRef(false);

  const focus = useCallback((node: HTMLHeadingElement | null) => {
    if (node && opened.current) node.focus();

    if (node) opened.current = true;
  }, []);

  return (
    <h2
      key={step}
      ref={focus}
      tabIndex={-1}
      className="scroll-mt-24 font-display text-2xl font-semibold outline-none"
    >
      {t(STEPS[step - 1] ?? STEPS[0])}
    </h2>
  );
};

const StepBody = ({ page, run }: { page: CheckoutPage; run: Run }) => {
  const { t } = useTranslation();
  const { form, held } = run;
  const first = form.travellers[0];

  if (run.step === 1) {
    return (
      <CountsStep
        page={page}
        counts={form.counts}
        onCounts={form.setCounts}
        onContinue={run.hold}
        busy={run.busy.holding}
        problem={run.holdProblem ?? (held && !held.live ? 'holdExpired' : null)}
        seatsLeft={run.seatsLeft}
      />
    );
  }

  if (run.step === 2) {
    return (
      <TravellersStep
        travellers={form.travellers}
        details={page.rules.details}
        problems={run.problems}
        singleRooms={page.tour.durationDays > 1}
        onChange={form.setTravellers}
        onBack={run.back}
        onContinue={run.toContact}
      />
    );
  }

  if (run.step === 3) {
    return (
      <ContactStep
        contact={form.contact}
        travelling={form.travelling}
        first={first ? `${first.firstName} ${first.lastName}`.trim() : ''}
        notes={form.notes}
        problems={run.problems}
        onContact={form.setContact}
        onTravelling={form.setTravelling}
        onNotes={form.setNotes}
        onBack={run.back}
        onContinue={run.toReview}
      />
    );
  }

  return (
    <>
      {run.priceProblem && !run.busy.pricing && (
        <ProblemNote problem={run.priceProblem}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            onClick={run.requote}
          >
            {t('Try again')}
          </Button>
        </ProblemNote>
      )}
      {run.bookProblem && <ProblemNote problem={run.bookProblem} />}
      {run.changed && <ProblemNote problem="priceChanged" />}
      <ReviewStep
        tour={page.tour}
        dates={page.departure.dates}
        travellers={form.travellers}
        contact={form.contact}
        travelling={form.travelling}
        quote={run.busy.pricing ? null : run.quote}
        changed={run.changed}
        accepted={run.accepted}
        onAccept={run.setAccepted}
        busy={run.busy.booking || run.expired}
        onBack={run.back}
        onBook={run.book}
      />
    </>
  );
};

/**
 * Booking a departure, in four steps on this page: travellers, their names, the contact, and the
 * review. TMS holds the seats, prices them and books; the page shows its answers.
 */
const Booking = ({ page, serverNow }: { page: CheckoutPage; serverNow: string }) => {
  const { t } = useTranslation();
  const run = useCheckout(page);
  const { step, held, quote } = run;
  const [skew] = useState(() => Date.parse(serverNow) - Date.now());

  return (
    <div className="grid gap-8 lg:grid-cols-12">
      <div className="flex min-w-0 flex-col gap-6 lg:col-span-8">
        <Steps current={step} />
        {held && step > 1 && (
          <HoldBar
            seats={held.seats}
            expiresAt={held.expiresAt}
            skew={skew}
            expired={run.expired}
            onExpired={run.onExpired}
          >
            <Button
              type="button"
              variant="accent"
              size="sm"
              disabled={run.busy.holding}
              onClick={run.hold}
            >
              {t('Hold the seats again')}
            </Button>
          </HoldBar>
        )}
        <StepHeading step={step} />
        <StepBody page={page} run={run} />
      </div>
      <aside aria-label={t('Your trip')} className="order-first lg:order-none lg:col-span-4">
        <div className="flex flex-col gap-4 rounded-2xl border border-line bg-raised p-5 lg:sticky lg:top-24">
          <p className="flex flex-col">
            <span className="font-semibold">{page.tour.name}</span>
            <span className="text-sm text-muted">{page.departure.dates}</span>
          </p>
          {quote && step < 4 && <PriceSummary quote={quote} />}
          {!quote && !held && <PublishedPrice price={page.departure.price} />}
          {held && <LetGo tourId={page.tour.id} />}
        </div>
      </aside>
    </div>
  );
};

/** The checkout, or, when its seats became a booking whose answer never arrived, that booking. */
export const Checkout = ({ page, serverNow }: { page: CheckoutPage; serverNow: string }) =>
  page.resume?.hold?.booked ? (
    <Recover kept={page.resume.draft !== null} />
  ) : (
    <Booking page={page} serverNow={serverNow} />
  );
