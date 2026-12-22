import { IconCalendar, IconUser, IconUserCheck } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PanelSection, Spinner, useOpenRecord } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormDate } from '~/components/DateFields.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import type { Enquiry, Outputs, Quotation } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { label } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { BOOKING, DEPARTURE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { PlanReview } from './PlanReview.tsx';
import { QuotationPreview } from './QuotationPreview.tsx';

interface Seat {
  /** The traveller's place in the list, which names its fields: `0`, `1`… */
  slot: number;
  type: string;
}

/** The quoted travellers in order: adults, then children, then infants. */
const typesOf = (quotation: Quotation): Seat[] =>
  [
    ...Array.from({ length: quotation.adults }, () => 'adult'),
    ...Array.from({ length: quotation.children }, () => 'child'),
    ...Array.from({ length: quotation.infants }, () => 'infant'),
  ].map((type, slot) => ({ type, slot }));

/** Each traveller's name as typed; empty until known. The customer's row takes their own name. */
const travellersOf = (form: FormData, count: number) =>
  Array.from({ length: count }, (_, index) => ({
    firstName: text(form, `firstName-${index}`),
    lastName: text(form, `lastName-${index}`),
  }));

/** The customer's row, if they travel: `none` until the member says so. */
const NONE = 'none';

const Travellers = ({
  seats,
  customer,
  customerSlot,
}: {
  seats: Seat[];
  customer: string;
  customerSlot: number | null;
}) => {
  const { t } = useTranslation('tms');

  return seats.map(({ slot, type }) => (
    <FormGroup key={`traveller-${String(slot)}`} title={`${String(slot + 1)}. ${label(type)}`}>
      {slot === customerSlot ? (
        <p className="text-sm">
          {customer} <span className="text-muted-foreground">· {t('Customer')}</span>
        </p>
      ) : (
        <>
          <FormInput label={t('First name')} icon={IconUser} name={`firstName-${slot}`} />
          <FormInput label={t('Last name')} icon={IconUser} name={`lastName-${slot}`} />
        </>
      )}
    </FormGroup>
  ));
};

/** Whether the customer travels, and as which quoted traveller: never assumed. */
const CustomerTravels = ({
  seats,
  onPick,
}: {
  seats: Seat[];
  onPick: (slot: number | null) => void;
}) => {
  const { t } = useTranslation('tms');

  const names: Record<string, string> = { [NONE]: t('No: they pay, others travel') };

  for (const { slot, type } of seats) {
    names[String(slot)] = t('Yes, as traveller {{n}} ({{type}})', {
      n: slot + 1,
      type: label(type),
    });
  }

  return (
    <FormSelect
      label={t('Is the booking customer travelling?')}
      icon={IconUserCheck}
      hint={t(
        'The quoted travellers stay as they are; the customer only takes a row if they travel.',
      )}
      name="customerSlot"
      options={Object.keys(names)}
      names={names}
      defaultValue={NONE}
      onChange={(value) => onPick(value === NONE ? null : Number(value))}
    />
  );
};

type Plan = Outputs['quotations']['previewDeparturePlan'];

interface Props {
  quotation: Quotation;
  enquiry: Enquiry;
  onDone: () => void;
}

interface Party {
  startDate: string;
  customerSlot: number | null;
  travellers: ReturnType<typeof travellersOf>;
}

const usePlanned = (onDone: () => void) => {
  const { open } = useOpenRecord();

  return useAfterChange(
    [
      orpc.quotations.key(),
      orpc.enquiries.key(),
      orpc.bookings.key(),
      orpc.departures.key(),
      orpc.operations.key(),
    ],
    (booking: { departureId: string }) => {
      onDone();
      open({ contentType: DEPARTURE, contentId: booking.departureId });
    },
  );
};

const partyNames = (types: Seat[], party: Party, customer: string) =>
  types.map(({ slot }) => {
    const person = party.travellers[slot];

    const name =
      party.customerSlot === slot
        ? customer
        : [person?.firstName, person?.lastName].filter(Boolean).join(' ');

    return { id: String(slot), name };
  });

const NewPlan = ({ quotation, enquiry, onDone }: Props) => {
  const { t } = useTranslation('tms');
  const types = typesOf(quotation);
  const [customerSlot, setCustomerSlot] = useState<number | null>(null);
  const [party, review] = useState<Party | null>(null);

  const plan = useQuery({
    ...orpc.quotations.previewDeparturePlan.queryOptions({
      input: { quotationId: quotation.id, startDate: party?.startDate },
    }),
    enabled: party !== null,
  });

  const convert = useMutation(orpc.quotations.convert.mutationOptions(usePlanned(onDone)));

  const submit = () => {
    if (party && plan.data?.state === 'new' && plan.data.reviewToken) {
      convert.mutate({ quotationId: quotation.id, ...party, reviewToken: plan.data.reviewToken });
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div hidden={party !== null}>
        <PanelSection title={t('Departure details')}>
          <SaveForm
            save={(form) =>
              review({
                startDate: text(form, 'startDate'),
                customerSlot,
                travellers: travellersOf(form, types.length),
              })
            }
            error={null}
            pending={false}
            submit={t('Review plan')}
            onCancel={onDone}
          >
            <FormGroup title={t('Basic information')}>
              <FormDate
                label={t('Starts')}
                icon={IconCalendar}
                name="startDate"
                required
                defaultValue={enquiry.travelFrom ?? ''}
              />
              <CustomerTravels seats={types} onPick={setCustomerSlot} />
            </FormGroup>
            <Travellers seats={types} customer={enquiry.contactName} customerSlot={customerSlot} />
          </SaveForm>
        </PanelSection>
      </div>
      {party && (
        <>
          {plan.isPending && <Spinner />}
          <ErrorText error={plan.error ?? convert.error} />
          {plan.data && (
            <PlanReview
              plan={plan.data}
              quotation={quotation}
              enquiry={enquiry}
              names={partyNames(types, party, enquiry.contactName)}
            />
          )}
          <QuotationPreview quotation={quotation} enquiry={enquiry} />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={convert.isPending} onClick={() => review(null)}>
              {t('Edit departure details')}
            </Button>
            <Button
              disabled={convert.isPending || plan.isFetching || !plan.data?.reviewToken}
              onClick={submit}
            >
              {t('Confirm departure plan')}
            </Button>
          </div>
        </>
      )}
    </div>
  );
};

const ExistingPlan = ({ plan, quotation, enquiry, onDone }: Props & { plan: Plan }) => {
  const { t } = useTranslation('tms');
  const { open } = useOpenRecord();

  const confirm = useMutation(
    orpc.quotations.confirmExistingDeparturePlan.mutationOptions(usePlanned(onDone)),
  );

  const { departureId, startDate, endDate, bookingId } = plan;

  const submit = () => {
    if (departureId && startDate && endDate)
      confirm.mutate({ quotationId: quotation.id, departureId, startDate, endDate });
  };

  return (
    <>
      <PlanReview plan={plan} quotation={quotation} enquiry={enquiry} names={plan.travellerNames} />
      <QuotationPreview quotation={quotation} enquiry={enquiry} />
      <ErrorText error={confirm.error} />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={confirm.isPending} onClick={onDone}>
          {t('Back to quotation')}
        </Button>
        {bookingId && (
          <Button
            variant="outline"
            onClick={() => open({ contentType: BOOKING, contentId: bookingId })}
          >
            {t('Open booking')}
          </Button>
        )}
        {departureId && (
          <Button
            variant="outline"
            onClick={() => open({ contentType: DEPARTURE, contentId: departureId })}
          >
            {t('Open departure')}
          </Button>
        )}
        {plan.state === 'existing' && (
          <Button disabled={confirm.isPending} onClick={submit}>
            {t('Confirm departure plan')}
          </Button>
        )}
      </div>
    </>
  );
};

/** Review the saved terms and operational gaps before creating or adopting a private departure. */
export const ConvertForm = (props: Props) => {
  const { t } = useTranslation('tms');
  const { quotation, onDone } = props;

  const plan = useQuery(
    orpc.quotations.previewDeparturePlan.queryOptions({
      input: { quotationId: quotation.id },
    }),
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <h2 className="text-lg font-semibold">{t('Review departure plan')}</h2>
      {plan.isPending && <Spinner />}
      <ErrorText error={plan.error} />
      {plan.data?.state === 'new' && <NewPlan {...props} />}
      {plan.data && plan.data.state !== 'new' && <ExistingPlan {...props} plan={plan.data} />}
      {!plan.data && (
        <Button variant="outline" onClick={onDone}>
          {t('Back to quotation')}
        </Button>
      )}
    </div>
  );
};
