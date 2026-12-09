import {
  IconBed,
  IconBuildingStore,
  IconBus,
  IconCalendar,
  IconCalendarRepeat,
  IconCoins,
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
import { fromAmountInput, oneOf, type TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormCheck } from '~/components/CheckFields.tsx';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { FormDate } from '~/components/DateFields.tsx';
import { FormGroup, FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { TourPicker } from '~/components/RecordPickers.tsx';
import { checked, int, list, optional, optionalInt, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { TOUR_MARKETS } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

const fieldsOf = (form: FormData) => {
  const currency = text(form, 'currency').toUpperCase();
  const budget = text(form, 'budget');

  return {
    contactName: text(form, 'contactName'),
    contactPhone: text(form, 'contactPhone'),
    contactEmail: text(form, 'contactEmail'),
    agencyName: text(form, 'agencyName'),
    market: oneOf(TOUR_MARKETS, text(form, 'market')) ?? 'inbound',
    destinations: list(form, 'destinations'),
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
    guideLanguages: list(form, 'guideLanguages'),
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
      <FormInput label={t('Name')} icon={IconUser} name="contactName" required />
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
    defaultValue={value}
  />
);

const Trip = () => {
  const { t } = useTranslation('tms');

  return (
    <FormGroup title={t('Trip')}>
      <FormSelect
        label={t('Market')}
        icon={IconPlaneArrival}
        name="market"
        options={TOUR_MARKETS}
        defaultValue="inbound"
        required
      />
      <FormInput
        label={t('Destinations')}
        icon={IconMapPin}
        name="destinations"
        hint={t('Separate with commas.')}
      />
      <FormDate label={t('From')} icon={IconCalendar} name="travelFrom" />
      <FormDate label={t('Until')} icon={IconCalendar} name="travelUntil" />
      <FormCheck
        label={t('Flexible dates')}
        icon={IconCalendarRepeat}
        name="flexibleDates"
        hint={t('The dates are a window the trip fits in.')}
      />
      <FormInput label={t('Days')} icon={IconCalendar} name="durationDays" type="number" min={1} />
      <Count name="adults" label={t('Adults')} value={1} />
      <Count name="children" label={t('Children')} value={0} />
      <Count name="infants" label={t('Infants')} value={0} />
      <TourPicker name="tourId" label={t('Start from tour')} />
    </FormGroup>
  );
};

const Requirements = ({ currency }: { currency?: string }) => {
  const { t } = useTranslation('tms');

  return (
    <FormGroup title={t('Requirements')}>
      <FormInput label={t('Accommodation')} icon={IconBed} name="accommodation" />
      <FormInput label={t('Transport')} icon={IconBus} name="transport" />
      <FormCheck label={t('Guide needed')} icon={IconUserStar} name="guideNeeded" />
      <FormInput
        label={t('Guide languages')}
        icon={IconLanguage}
        name="guideLanguages"
        hint={t('Separate with commas.')}
      />
      <FormInput
        label={t('Budget')}
        icon={IconCoins}
        name="budget"
        type="number"
        step="any"
        min={0}
      />
      <CurrencySelect defaultValue={currency} />
      <FormTextarea
        label={t('Special requests')}
        icon={IconNotes}
        name="specialRequests"
        rows={3}
      />
    </FormGroup>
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
      save={(form) => create.mutate(fieldsOf(form))}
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
