import { IconLock } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FormSheet } from '~/components/FormSheet.tsx';
import { Section } from '~/components/Page.tsx';
import { ReasonForm } from '~/components/ReasonForm.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Enquiry, Quotation } from '~/lib/api.ts';
import { day, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { usePanelForm } from '~/lib/panelForm.ts';
import { QUOTATION } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { ConvertForm } from './ConvertForm.tsx';
import { QuotationEditor } from './QuotationEditor.tsx';
import { QuotationLines } from './QuotationLines.tsx';
import { average, QuotationPreview, quotationName } from './QuotationPreview.tsx';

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

const DeclineForm = ({
  quotation,
  inTab,
  onDone,
}: {
  quotation: Quotation;
  /** In its enquiry's tab, where the form opens beside the page; its own panel shows it in place. */
  inTab: boolean;
  onDone: () => void;
}) => {
  const { t } = useTranslation('tms');

  const decline = useMutation(
    orpc.quotations.decline.mutationOptions(useAfterChange([orpc.quotations.key()], onDone)),
  );

  const title = t('Decline {{name}}', { name: quotationName(quotation) });

  const form = (
    <ReasonForm
      title={inTab ? undefined : title}
      submit={t('Decline')}
      mutation={decline}
      reasons={[t('Too expensive'), t('Dates changed'), t('Chose another company')]}
      onSubmit={(reason) => decline.mutate({ id: quotation.id, reason })}
      onCancel={onDone}
    />
  );

  return inTab ? (
    <FormSheet title={title} onClose={onDone}>
      {form}
    </FormSheet>
  ) : (
    form
  );
};

/** One quotation version: its figures and actions, then the editor (a draft) or what was sent. */
export const QuotationView = ({
  quotation,
  enquiry,
  menu,
}: {
  quotation: Quotation;
  enquiry: Enquiry;
  /** Its menu where it isn't the open record, whose menu is in the header. */
  menu?: ReactNode;
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { form, close } = usePanelForm(QUOTATION, quotation.id);
  const editable = quotation.status === 'draft' && can('tms.quotation.manage');

  const inTab = menu !== undefined;

  if (form === 'decline' && !inTab) {
    return <DeclineForm quotation={quotation} inTab={false} onDone={close} />;
  }

  if (form === 'book') {
    return <ConvertForm quotation={quotation} enquiry={enquiry} onDone={close} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <Section
        title={
          <span className="flex items-center gap-2">
            {quotationName(quotation)} <StatusBadge status={quotation.status} />
          </span>
        }
        actions={menu}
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
        {quotation.declineReason && (
          <p className="text-sm text-muted-foreground">{quotation.declineReason}</p>
        )}
      </Section>
      {editable && form !== 'preview' ? (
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
      {form === 'decline' && <DeclineForm quotation={quotation} inTab onDone={close} />}
    </div>
  );
};
