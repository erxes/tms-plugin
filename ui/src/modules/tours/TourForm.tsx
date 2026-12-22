import { useMutation, useQuery } from '@tanstack/react-query';
import {
  IconCalendar,
  IconCalendarRepeat,
  IconHash,
  IconLetterCase,
  IconNotes,
  IconPlaneArrival,
  IconReceipt2,
  IconUsers,
} from '@tabler/icons-react';
import { oneOf, type TDataValue, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useRecordNavigation } from '~/lib/recordNavigation.ts';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import { int, optional, optionalInt, text, texts } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { PRICING_MODES, TOUR_MARKETS, TOUR_SCHEDULINGS } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
import { ImageField, ImageForm } from './ImageField.tsx';
import { FieldRows } from '@/fields/FieldRows.tsx';
import { CategoryField, DestinationsPicker } from '@/places/PlaceFields.tsx';

const fieldsOf = (form: FormData) => ({
  name: text(form, 'name'),
  imageIds: texts(form, 'imageIds'),
  code: optional(form, 'code') ?? undefined,
  durationDays: int(form, 'durationDays'),
  scheduling: oneOf(TOUR_SCHEDULINGS, text(form, 'scheduling')) ?? undefined,
  market: oneOf(TOUR_MARKETS, text(form, 'market')),
  pricingMode: oneOf(PRICING_MODES, text(form, 'pricingMode')) ?? undefined,
  currency: text(form, 'currency').toUpperCase(),
  destinations: texts(form, 'destinations'),
  category: text(form, 'category'),
  maxGroupSize: optionalInt(form, 'maxGroupSize'),
  description: text(form, 'description'),
});

const TourFields = ({ currency }: { currency?: string }) => {
  const { t } = useTranslation('tms');
  const [places, setPlaces] = useState<string[]>([]);

  return (
    <>
      <FormInput label={t('Name')} icon={IconLetterCase} name="name" required />
      <FormInput
        label={t('Code')}
        icon={IconHash}
        name="code"
        maxLength={40}
        hint={t('Left empty, one is made from the name and days')}
      />
      <FormInput
        label={t('Days')}
        icon={IconCalendar}
        name="durationDays"
        type="number"
        min={1}
        required
        defaultValue={1}
      />
      <FormSelect
        label={t('Runs')}
        icon={IconCalendarRepeat}
        name="scheduling"
        options={TOUR_SCHEDULINGS}
        defaultValue="scheduled"
        required
        hint={t('On request needs no departures or fixed seats')}
      />
      <FormSelect
        label={t('Pricing')}
        icon={IconReceipt2}
        name="pricingMode"
        options={PRICING_MODES}
        defaultValue="per_person"
        required
        hint={t('Separate from how it runs: a scheduled tour can be priced on request')}
      />
      <FormSelect
        label={t('Market')}
        icon={IconPlaneArrival}
        name="market"
        options={TOUR_MARKETS}
        hint={t('Needed to publish')}
      />
      <CurrencySelect required defaultValue={currency} />
      <DestinationsPicker places={places} name="destinations" onChange={setPlaces} />
      <CategoryField defaultValue="" />
      <FormInput
        label={t('Max group')}
        icon={IconUsers}
        name="maxGroupSize"
        type="number"
        min={1}
      />
      <FormTextarea label={t('Description')} icon={IconNotes} name="description" rows={4} />
    </>
  );
};

/**
 * A new tour under core's "New tour" header, in the organisation's currency. Once made, it
 * opens in the builder, on the basics this form left out.
 */
export const TourNew = ({ onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const { openBuilder } = useRecordNavigation();
  const settings = useQuery(orpc.settings.get.queryOptions());
  const [values, setValues] = useState<Record<string, TDataValue>>({});

  const create = useMutation(
    orpc.tours.create.mutationOptions(
      useAfterChange(
        [orpc.tours.key(), orpc.destinations.key(), orpc.tourCategories.key()],
        (saved: { id: string }) => openBuilder(saved.id),
      ),
    ),
  );

  return (
    <ImageForm
      save={(form) => create.mutate({ ...fieldsOf(form), values })}
      error={create.error}
      pending={create.isPending}
      submit={t('Create tour')}
      onCancel={onCancel}
    >
      <TourFields currency={settings.data?.defaultCurrency ?? undefined} />
      <div className="pt-1">
        <ImageField name="imageIds" label={t('Tour images')} limit={20} thumbnail />
      </div>
      <FieldRows recordType="tms.tour" appliesTo={{}} values={values} onChange={setValues} />
    </ImageForm>
  );
};
