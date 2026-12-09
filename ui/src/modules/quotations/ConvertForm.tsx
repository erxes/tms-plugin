import { IconCalendar, IconUser, IconUserCheck } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { PanelSection, useOpenRecord } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormDate } from '~/components/DateFields.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import type { Enquiry, Quotation } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { BOOKING } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { quotationName } from './QuotationPreview.tsx';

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

/**
 * Books the accepted quotation: the date it starts and who travels. The customer books; they
 * travel only if the member says so, in the row picked. The other travellers are passengers of
 * the booking, not customers, and their names can come later. TMS makes the private trip, its
 * departure and the booking at the agreed price, once.
 */
export const ConvertForm = ({
  quotation,
  enquiry,
  onDone,
}: {
  quotation: Quotation;
  enquiry: Enquiry;
  onDone: () => void;
}) => {
  const { t } = useTranslation('tms');
  const { open } = useOpenRecord();
  const types = typesOf(quotation);
  const [customerSlot, setCustomerSlot] = useState<number | null>(null);

  const convert = useMutation(
    orpc.quotations.convert.mutationOptions(
      useAfterChange(
        [orpc.quotations.key(), orpc.enquiries.key(), orpc.bookings.key()],
        (booking: { id: string }) => {
          onDone();
          open({ contentType: BOOKING, contentId: booking.id });
        },
      ),
    ),
  );

  return (
    <PanelSection
      title={t('Book {{name}} for {{total}}', {
        name: quotationName(quotation),
        total: money(quotation.sellingTotal, quotation.currency),
      })}
    >
      <SaveForm
        save={(form) =>
          convert.mutate({
            quotationId: quotation.id,
            startDate: text(form, 'startDate'),
            customerSlot,
            travellers: travellersOf(form, types.length),
          })
        }
        error={convert.error}
        pending={convert.isPending}
        submit={t('Create booking')}
        onCancel={onDone}
      >
        <FormDate
          label={t('Starts')}
          icon={IconCalendar}
          name="startDate"
          required
          defaultValue={enquiry.travelFrom ?? ''}
        />
        <CustomerTravels seats={types} onPick={setCustomerSlot} />
        <Travellers seats={types} customer={enquiry.contactName} customerSlot={customerSlot} />
      </SaveForm>
    </PanelSection>
  );
};
