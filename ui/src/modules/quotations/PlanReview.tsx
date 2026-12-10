import { useTranslation } from 'react-i18next';
import { RecordLink } from '~/components/Panel.tsx';
import { DEPARTURE } from '~/lib/records.ts';
import { Section } from '~/components/Page.tsx';
import type { Enquiry, Outputs, Quotation } from '~/lib/api.ts';
import { day, money } from '~/lib/format.ts';
import { sayOf } from '~/lib/mutate.ts';

type Plan = Outputs['quotations']['previewDeparturePlan'];

const Requirements = ({ plan }: { plan: Plan }) => {
  const { t } = useTranslation('tms');

  return (
    plan.requirements.length > 0 && (
      <div>
        <h3 className="font-medium">{t('Supplier requirements')}</h3>
        <ul className="space-y-1 wrap-anywhere text-sm">
          {plan.requirements.map((service) => (
            <li key={service.id}>
              {[
                service.dayNumber && t('Day {{n}}', { n: service.dayNumber }),
                service.supplierName,
                service.description,
              ]
                .filter(Boolean)
                .join(' · ')}
            </li>
          ))}
        </ul>
      </div>
    )
  );
};

const PlanNotices = ({ plan }: { plan: Plan }) => {
  const { t } = useTranslation('tms');
  const notes = [...plan.blocking, ...plan.warnings];

  return (
    <>
      {plan.problem && (
        <p role="alert" className="text-sm text-warning-text">
          {t(plan.problem)}
        </p>
      )}
      {plan.state === 'reviewed' && (
        <output className="text-sm">{t('Departure plan confirmed')}</output>
      )}
      {plan.state === 'reviewed' && plan.departureId && (
        <RecordLink contentType={DEPARTURE} contentId={plan.departureId}>
          {t('Open departure to manage supplier commitments')}
        </RecordLink>
      )}
      {plan.state === 'new' && (
        <p className="text-sm">
          {t(
            'Confirm to create one private departure and one pending booking at the agreed price. Sales stay closed.',
          )}
        </p>
      )}
      {plan.state === 'existing' && (
        <p className="text-sm">
          {t(
            'Confirm to link the existing departure and booking, close sales and copy the quoted costs. The original booking stays as it is.',
          )}
        </p>
      )}
      {notes.length > 0 && (
        <ul
          className="list-inside list-disc space-y-1 text-sm text-warning-text"
          aria-label={t('Readiness warnings')}
        >
          {notes.map((note) => (
            <li key={note.reason}>{sayOf(note)}</li>
          ))}
        </ul>
      )}
    </>
  );
};

export const PlanReview = ({
  plan,
  quotation,
  enquiry,
  names,
}: {
  plan: Plan;
  quotation: Quotation;
  enquiry: Enquiry;
  names: Plan['travellerNames'];
}) => {
  const { t } = useTranslation('tms');

  const facts = [
    [t('Accepted quotation'), plan.reference],
    [t('Customer'), enquiry.contactName],
    [
      t('Dates'),
      [plan.startDate, plan.endDate]
        .filter((date) => date !== null)
        .map(day)
        .join(' – '),
    ],
    [t('Destinations'), enquiry.destinations.join(' · ')],
    [t('Transport'), enquiry.transport],
    [t('Accommodation'), enquiry.accommodation],
    [t('Guide languages'), enquiry.guideLanguages.join(', ')],
    [t('Agreed price'), money(quotation.sellingTotal, quotation.currency)],
    [t('Travellers'), String(plan.bookedTravellers ?? quotation.travellers)],
    [t('Seats'), String(plan.bookedSeats ?? plan.quotedSeats)],
    ...(plan.plannedCost === null || plan.plannedMargin === null
      ? []
      : [
          [t('Quoted planned cost'), money(plan.plannedCost, quotation.currency)],
          [t('Quoted planned margin'), money(plan.plannedMargin, quotation.currency)],
        ]),
  ];

  return (
    <Section title={t('Departure plan summary')}>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="wrap-anywhere font-medium">{value || '—'}</dd>
          </div>
        ))}
      </dl>
      <ol
        className="list-inside list-decimal space-y-1 wrap-anywhere text-sm"
        aria-label={t('Travellers')}
      >
        {names.map(({ id, name }) => (
          <li key={id}>{name || t('Name to confirm')}</li>
        ))}
      </ol>
      <Requirements plan={plan} />
      <PlanNotices plan={plan} />
    </Section>
  );
};
