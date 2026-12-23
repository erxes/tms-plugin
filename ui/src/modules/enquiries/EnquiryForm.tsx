import type { Enquiry } from '~/lib/api.ts';
import {
  IconBed,
  IconBuildingStore,
  IconBus,
  IconCalendar,
  IconCalendarRepeat,
  IconLanguage,
  IconMail,
  IconMapPin,
  IconNotes,
  IconPhone,
  IconPlaneArrival,
  IconUser,
  IconUsers,
  IconUserStar,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toAmountInput, fromAmountInput, oneOf, type TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { OptionalSection, MoreFields } from '~/components/OptionalSection.tsx';
import { FormCheck } from '~/components/CheckFields.tsx';
import { AmountWithCurrency } from '~/components/CurrencySelect.tsx';
import { FormDate } from '~/components/DateFields.tsx';
import { FormGroup, FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import { TagsField } from '~/components/TagsField.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { TourPicker } from '~/components/RecordPickers.tsx';
import { checked, hasFieldValue, int, items, optional, optionalInt, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { TOUR_MARKETS } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

const tripOf = (form: FormData) => {
  const currency = text(form, 'currency').toUpperCase();
  const budget = text(form, 'budget');

  return {
    market: oneOf(TOUR_MARKETS, text(form, 'market')) ?? 'inbound',
    destinations: items(form, 'destinations'),
    travelFrom: optional(form, 'travelFrom'),
    travelUntil: optional(form, 'travelUntil'),
    flexibleDates: checked(form, 'flexibleDates'),
    durationDays: optionalInt(form, 'durationDays'),
    adults: int(form, 'adults'),
    children: int(form, 'children'),
    infants: int(form, 'infants'),
    accommodation: text(form, 'accommodation'),
    transport: text(form, 'transport'),
    guideNeeded: checked(form, 'guideNeeded'),
    guideLanguages: items(form, 'guideLanguages'),
    budget: budget ? fromAmountInput(budget, currency) : null,
    budgetCurrency: budget && currency ? currency : null,
    tourId: optional(form, 'tourId'),
    specialRequests: text(form, 'specialRequests'),
  };
};

const Customer = () => {
  const { t } = useTranslation('tms');

  return (
    <FormGroup title={t('Customer')}>
      <FormInput
        label={t('Name')}
        icon={IconUser}
        name="contactName"
        placeholder={t('Customer name')}
        required
      />
      <FormInput label={t('Phone')} icon={IconPhone} name="contactPhone" type="tel" />
      <FormInput label={t('Email')} icon={IconMail} name="contactEmail" type="email" />
      <FormInput
        label={t('Agency')}
        icon={IconBuildingStore}
        name="agencyName"
        hint={t('Through an agency? Its name; it is found or added in contacts.')}
      />
    </FormGroup>
  );
};

const Count = ({ name, label, value }: { name: string; label: string; value: number }) => (
  <FormInput
    label={label}
    icon={IconUsers}
    name={name}
    type="number"
    min={0}
    max={500}
    defaultValue={value}
  />
);

const Trip = ({ enquiry }: { enquiry?: Enquiry }) => {
  const { t } = useTranslation('tms');

  return (
    <FormGroup title={t('Trip')}>
      <FormSelect
        label={t('Market')}
        icon={IconPlaneArrival}
        name="market"
        options={TOUR_MARKETS}
        defaultValue={enquiry?.market ?? 'inbound'}
        required
      />
      <TagsField
        label={t('Destinations')}
        icon={IconMapPin}
        name="destinations"
        defaultValue={enquiry?.destinations ?? undefined}
      />
      <Count name="adults" label={t('Adults')} value={enquiry?.adults ?? 1} />
      <Count name="children" label={t('Children')} value={enquiry?.children ?? 0} />
      <Count name="infants" label={t('Infants')} value={enquiry?.infants ?? 0} />
      <TourPicker
        defaultValue={
          enquiry?.tourId ? { id: enquiry.tourId, name: enquiry.tourName || enquiry.tourId } : null
        }
        name="tourId"
        label={t('Start from tour')}
      />
    </FormGroup>
  );
};

const Requirements = ({ currency, enquiry }: { currency?: string; enquiry?: Enquiry }) => {
  const { t } = useTranslation('tms');

  return (
    <MoreFields>
      <TravelDates enquiry={enquiry} />
      <OptionalSection
        filled={
          !!(
            enquiry?.accommodation ||
            enquiry?.transport ||
            enquiry?.guideNeeded ||
            enquiry?.guideLanguages.length ||
            enquiry?.specialRequests ||
            enquiry?.budget != null
          )
        }
        label={t('Requirements')}
        icon={IconBed}
        hasValues={(box) => hasFieldValue(box, (field) => field.name !== 'currency')}
      >
        <FormInput
          label={t('Accommodation')}
          icon={IconBed}
          name="accommodation"
          defaultValue={enquiry?.accommodation ?? undefined}
        />
        <FormInput
          label={t('Transport')}
          icon={IconBus}
          name="transport"
          defaultValue={enquiry?.transport ?? undefined}
        />
        <FormCheck
          label={t('Guide needed')}
          icon={IconUserStar}
          name="guideNeeded"
          defaultChecked={enquiry?.guideNeeded ?? undefined}
        />
        <TagsField
          label={t('Guide languages')}
          icon={IconLanguage}
          name="guideLanguages"
          defaultValue={enquiry?.guideLanguages ?? undefined}
        />
        <AmountWithCurrency
          name="budget"
          defaultValue={
            enquiry && enquiry.budget !== null && enquiry.budgetCurrency
              ? toAmountInput(enquiry.budget, enquiry.budgetCurrency)
              : undefined
          }
          label={t('Budget')}
          currency={currency}
        />
        <FormTextarea
          label={t('Special requests')}
          icon={IconNotes}
          name="specialRequests"
          defaultValue={enquiry?.specialRequests ?? undefined}
          rows={3}
        />
      </OptionalSection>
    </MoreFields>
  );
};

/** A new enquiry under core's "New enquiry" header: who asks, the trip and what it needs. */
export const EnquiryNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const settings = useQuery(orpc.settings.get.queryOptions());

  const create = useMutation(
    orpc.enquiries.create.mutationOptions(
      useAfterChange([orpc.enquiries.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
  );

  return (
    <SaveForm
      save={(form) =>
        create.mutate({
          contactName: text(form, 'contactName'),
          contactPhone: text(form, 'contactPhone'),
          contactEmail: text(form, 'contactEmail'),
          agencyName: text(form, 'agencyName'),
          ...tripOf(form),
        })
      }
      error={create.error}
      pending={create.isPending}
      submit={t('Create enquiry')}
      onCancel={onCancel}
    >
      <Customer />
      <Trip />
      <Requirements currency={settings.data?.defaultCurrency ?? undefined} />
    </SaveForm>
  );
};

export const EnquiryEdit = ({ enquiry, done }: { enquiry: Enquiry; done: () => void }) => {
  const { t } = useTranslation('tms');
  const settings = useQuery(orpc.settings.get.queryOptions());

  const update = useMutation(
    orpc.enquiries.update.mutationOptions(useAfterChange([orpc.enquiries.key()], done)),
  );

  return (
    <SaveForm
      save={(form) =>
        update.mutate({ id: enquiry.id, ...tripOf(form), notes: text(form, 'notes') })
      }
      onCancel={done}
      error={update.error}
      pending={update.isPending}
      lockWhileSaving
    >
      <Trip enquiry={enquiry} />
      <Requirements
        enquiry={enquiry}
        currency={enquiry.budgetCurrency ?? settings.data?.defaultCurrency ?? undefined}
      />
      <FormTextarea
        label={t('Notes')}
        icon={IconNotes}
        name="notes"
        defaultValue={enquiry.notes}
        rows={3}
      />
    </SaveForm>
  );
};

const TravelDates = ({ enquiry }: { enquiry?: Enquiry }) => {
  const { t } = useTranslation('tms');

  return (
    <OptionalSection
      filled={
        !!(
          enquiry?.travelFrom ||
          enquiry?.travelUntil ||
          enquiry?.flexibleDates ||
          enquiry?.durationDays
        )
      }
      label={t('Dates and duration')}
      icon={IconCalendar}
    >
      <FormDate
        label={t('From')}
        icon={IconCalendar}
        name="travelFrom"
        defaultValue={enquiry?.travelFrom ?? undefined}
      />
      <FormDate
        label={t('Until')}
        icon={IconCalendar}
        name="travelUntil"
        defaultValue={enquiry?.travelUntil ?? undefined}
      />
      <FormCheck
        label={t('Flexible dates')}
        icon={IconCalendarRepeat}
        name="flexibleDates"
        defaultChecked={enquiry?.flexibleDates ?? undefined}
        hint={t('The dates are a window the trip fits in.')}
      />
      <FormInput
        label={t('Days')}
        icon={IconCalendar}
        name="durationDays"
        defaultValue={enquiry?.durationDays ?? undefined}
        max={365}
        type="number"
        min={1}
      />
    </OptionalSection>
  );
};
