import { IconLock } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, useOpenRecord } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText, Section } from '~/components/Page.tsx';
import { ReasonForm } from '~/components/ReasonForm.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Enquiry, Quotation } from '~/lib/api.ts';
import { day, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { BOOKING } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { ConvertForm } from './ConvertForm.tsx';
import { QuotationEditor } from './QuotationEditor.tsx';
import { QuotationLines } from './QuotationLines.tsx';
import { average, QuotationPreview, quotationName } from './QuotationPreview.tsx';

type Form = 'decline' | 'book' | null;

const Figures = ({ quotation }: { quotation: Quotation }) => {
  const { t } = useTranslation('tms');

  const facts = [
    [t('Price'), money(quotation.sellingTotal, quotation.currency)],
    [
      t('Travellers'),
      t('{{travellers}} ({{adults}} + {{children}} + {{infants}}) · seats: {{seats}}', {
        travellers: quotation.travellers,
        adults: quotation.adults,
        children: quotation.children,
        infants: quotation.infants,
        seats: quotation.seats,
      }),
    ],
    [t('Average per traveller'), average(quotation)],
    ...(quotation.costTotal === null
      ? []
      : [
          [t('Cost'), money(quotation.costTotal, quotation.currency)],
          [t('Margin'), `${quotation.marginPercent ?? '0.00'}%`],
        ]),
    [t('Valid until'), quotation.validUntil ? day(quotation.validUntil) : '—'],
  ];

  return (
    <dl className="grid grid-cols-2 gap-2 rounded-lg border p-3 text-sm sm:grid-cols-3 lg:grid-cols-4">
      {facts.map(([name, value]) => (
        <div key={name} className="flex flex-col">
          <dt className="text-xs text-muted-foreground">{name}</dt>
          <dd className="font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
};

/** What can happen to the quotation now, as the member may do it. */
const Actions = ({
  quotation,
  onForm,
  onSelect,
}: {
  quotation: Quotation;
  onForm: (form: Form) => void;
  onSelect: (id: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const after = useAfterChange([orpc.quotations.key(), orpc.enquiries.key()]);
  const issue = useMutation(orpc.quotations.issue.mutationOptions(after));
  const accept = useMutation(orpc.quotations.accept.mutationOptions(after));

  const revise = useMutation(
    orpc.quotations.revise.mutationOptions(
      useAfterChange([orpc.quotations.key()], (draft: { id: string }) => onSelect(draft.id)),
    ),
  );

  const issuer = can('tms.quotation.issue');
  const status = quotation.status;

  const plan =
    issuer &&
    can('tms.departure.manage') &&
    can('tms.booking.manage') &&
    can('tms.booking.view') &&
    can('tms.tour.view');

  const pending = issue.isPending || accept.isPending || revise.isPending;

  return (
    <div className="flex flex-wrap gap-2">
      {status === 'draft' && issuer && (
        <Button disabled={pending} onClick={() => issue.mutate({ id: quotation.id })}>
          {t('Issue')}
        </Button>
      )}
      {status === 'issued' && issuer && (
        <>
          <Button disabled={pending} onClick={() => accept.mutate({ id: quotation.id })}>
            {t('Accept')}
          </Button>
          <Button variant="outline" onClick={() => onForm('decline')}>
            {t('Decline')}
          </Button>
        </>
      )}
      {['issued', 'declined', 'expired'].includes(status) && can('tms.quotation.manage') && (
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => revise.mutate({ id: quotation.id })}
        >
          {t('Revise')}
        </Button>
      )}
      {status === 'accepted' && plan && (
        <Button onClick={() => onForm('book')}>{t('Review departure plan')}</Button>
      )}
      {quotation.bookingId && (
        <Button
          variant="outline"
          onClick={() => open({ contentType: BOOKING, contentId: quotation.bookingId ?? '' })}
        >
          {t('Open booking')}
        </Button>
      )}
      <ErrorText error={issue.error ?? accept.error ?? revise.error} />
    </div>
  );
};

const DeclineForm = ({ quotation, onDone }: { quotation: Quotation; onDone: () => void }) => {
  const { t } = useTranslation('tms');

  const decline = useMutation(
    orpc.quotations.decline.mutationOptions(useAfterChange([orpc.quotations.key()], onDone)),
  );

  return (
    <ReasonForm
      title={t('Decline {{name}}', { name: quotationName(quotation) })}
      submit={t('Decline')}
      mutation={decline}
      reasons={[t('Too expensive'), t('Dates changed'), t('Chose another company')]}
      onSubmit={(reason) => decline.mutate({ id: quotation.id, reason })}
      onCancel={onDone}
    />
  );
};

/** One quotation version: its figures and actions, then the editor (a draft) or what was sent. */
export const QuotationView = ({
  quotation,
  enquiry,
  onSelect,
}: {
  quotation: Quotation;
  enquiry: Enquiry;
  onSelect: (id: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [form, setForm] = useState<Form>(null);
  const [preview, setPreview] = useState(false);
  const editable = quotation.status === 'draft' && can('tms.quotation.manage');

  if (form === 'decline') return <DeclineForm quotation={quotation} onDone={() => setForm(null)} />;

  if (form === 'book') {
    return <ConvertForm quotation={quotation} enquiry={enquiry} onDone={() => setForm(null)} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <Section
        title={
          <span className="flex items-center gap-2">
            {quotationName(quotation)} <StatusBadge status={quotation.status} />
          </span>
        }
        actions={
          editable && (
            <Button variant="ghost" onClick={() => setPreview(!preview)}>
              {preview ? t('Edit') : t('Customer view')}
            </Button>
          )
        }
      >
        <Figures quotation={quotation} />
        {quotation.missingRates > 0 && (
          <output className="block text-sm text-warning-text">
            {t(
              '{{count}} lines need a rate into {{currency}}: the price leaves them out until then.',
              {
                count: quotation.missingRates,
                currency: quotation.currency,
              },
            )}
          </output>
        )}
        <Actions quotation={quotation} onForm={setForm} onSelect={onSelect} />
        {quotation.declineReason && (
          <p className="text-sm text-muted-foreground">{quotation.declineReason}</p>
        )}
      </Section>
      {editable && !preview ? (
        <QuotationEditor key={quotation.id} quotation={quotation} />
      ) : (
        <QuotationPreview quotation={quotation} enquiry={enquiry} />
      )}
      {!quotation.costsHidden && <QuotationLines quotation={quotation} editable={editable} />}
      {quotation.internalNotes && !editable && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <IconLock className="size-4" aria-hidden /> {quotation.internalNotes}
        </p>
      )}
    </div>
  );
};
