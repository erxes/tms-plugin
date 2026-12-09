import { useTranslation } from 'react-i18next';
import { Button } from '../ui/button.tsx';
import { Check } from '../ui/form.tsx';
import { Skeleton } from '../ui/states.tsx';
import { BookingRules } from './BookingRules.tsx';
import { StepButtons } from './DetailSteps.tsx';
import type { ContactForm, TravellerForm } from './forms.ts';
import type { CheckoutPage } from './page.server.ts';
import { PriceSummary } from './PriceSummary.tsx';
import type { QuoteDue, QuoteView } from './views.server.ts';

const TYPE_NAMES = { adult: 'Adult', child: 'Child', infant: 'Infant' } as const;

/** What the booking will say: the trip, each traveller, and who books. */
const TripSummary = ({
  tourName,
  dates,
  travellers,
  booker,
  contact,
}: {
  tourName: string;
  dates: string;
  travellers: TravellerForm[];
  booker: string;
  contact: ContactForm;
}) => {
  const { t } = useTranslation();

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line bg-raised p-5 text-sm">
      <h3 className="font-semibold">{tourName}</h3>
      <p className="text-muted">{dates}</p>
      <ul className="flex flex-col gap-1">
        {travellers.map((traveller) => (
          <li key={traveller.slot} className="flex justify-between gap-3">
            <span className="min-w-0 truncate">
              {`${traveller.firstName} ${traveller.lastName}`.trim()}
            </span>
            <span className="shrink-0 text-muted">
              {t(TYPE_NAMES[traveller.type])}
              {traveller.singleRoom && ` · ${t('single room')}`}
            </span>
          </li>
        ))}
      </ul>
      <p className="border-t border-line pt-3">
        <span className="block text-muted">{t('Booked by')}</span>
        {booker} · {contact.email} · {contact.phone}
      </p>
    </section>
  );
};

/** What falls due by when if booked now, as TMS plans it. */
const Schedule = ({ rows }: { rows: QuoteDue[] }) => {
  const { t } = useTranslation();

  return (
    <dl className="mt-3 flex flex-col gap-1 text-sm">
      {rows.map((row) => (
        <div key={`${row.kind}-${row.date}`} className="flex justify-between gap-4">
          <dt className="text-muted">
            {row.kind === 'deposit'
              ? t('Deposit, when you book')
              : row.kind === 'installment'
                ? t('Installment by {{date}}', { date: row.date })
                : t('Balance by {{date}}', { date: row.date })}
          </dt>
          <dd className="tabular-nums">{row.amount}</dd>
        </div>
      ))}
    </dl>
  );
};

/** TMS's price now, when it was priced, and what is due by when; a skeleton while it prices. */
const PriceCheck = ({ quote }: { quote: QuoteView | null }) => {
  const { t } = useTranslation();

  return (
    <section className="rounded-2xl border border-line bg-raised p-5">
      {quote ? (
        <PriceSummary quote={quote} heading={t('Price')} />
      ) : (
        <div aria-busy className="flex flex-col gap-2">
          <span className="sr-only">{t('Checking the price…')}</span>
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-8 w-full" />
        </div>
      )}
      {quote && (
        <p className="mt-3 text-xs text-muted">
          {t('Priced at {{time}}. We check the price and seats again when you book.', {
            time: quote.quotedAtText,
          })}
        </p>
      )}
      {quote && quote.schedule.length > 0 && <Schedule rows={quote.schedule} />}
    </section>
  );
};

/**
 * Step 4: everything the booking will say, and TMS's price for it now. Booking checks the seats
 * and the price once more; a new price must be accepted before anything is booked.
 */
export const ReviewStep = ({
  tour,
  dates,
  travellers,
  contact,
  travelling,
  quote,
  changed,
  accepted,
  onAccept,
  busy,
  onBack,
  onBook,
}: {
  tour: CheckoutPage['tour'];
  dates: string;
  travellers: TravellerForm[];
  contact: ContactForm;
  travelling: boolean;
  quote: QuoteView | null;
  /** The price is new since the visitor last saw it. */
  changed: boolean;
  accepted: boolean;
  onAccept: (accepted: boolean) => void;
  busy: boolean;
  onBack: () => void;
  onBook: () => void;
}) => {
  const { t } = useTranslation();
  const first = travellers[0];
  const booker = travelling && first ? `${first.firstName} ${first.lastName}`.trim() : contact.name;

  return (
    <div className="flex flex-col gap-5">
      <TripSummary
        tourName={tour.name}
        dates={dates}
        travellers={travellers}
        booker={booker}
        contact={contact}
      />
      <PriceCheck quote={quote} />
      <BookingRules tour={tour} />
      {changed && (
        <Check
          label={t('I accept the new price')}
          checked={accepted}
          onChange={(event) => onAccept(event.target.checked)}
        />
      )}
      <StepButtons
        onBack={onBack}
        next={
          <Button
            type="button"
            variant="accent"
            size="lg"
            disabled={busy || !quote || (changed && !accepted)}
            onClick={onBook}
          >
            {busy ? t('Booking…') : t('Confirm the booking')}
          </Button>
        }
      />
    </div>
  );
};
