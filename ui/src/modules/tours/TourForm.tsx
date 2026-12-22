import { useMutation, useQuery } from '@tanstack/react-query';
import { IconHash, IconLetterCase, IconNotes, IconMapPin } from '@tabler/icons-react';
import { type TDataValue, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useRecordNavigation } from '~/lib/recordNavigation.ts';
import { FormGroup, FormInput, FormTextarea } from '~/components/Forms.tsx';
import { optional, text, texts } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { SellingGroup, sellingFieldsOf } from './SellingGroup.tsx';
import { TourSection } from './TourSection.tsx';
import { TemplateChoice } from './TemplateChoice.tsx';
import { ImageField, ImageForm } from './ImageField.tsx';
import { FieldRows } from '@/fields/FieldRows.tsx';
import { CategoryField, DestinationsPicker } from '@/places/PlaceFields.tsx';

const fieldsOf = (form: FormData) => ({
  name: text(form, 'name'),
  imageIds: texts(form, 'imageIds'),
  code: optional(form, 'code') ?? undefined,
  itineraryTemplateId: optional(form, 'itineraryTemplateId') ?? undefined,
  durationDays: Number(text(form, 'durationDays')),
  ...sellingFieldsOf(form),
  destinations: texts(form, 'destinations'),
  category: text(form, 'category'),
  description: text(form, 'description'),
});

const TourFields = ({ currency }: { currency?: string }) => {
  const { t } = useTranslation('tms');
  const [places, setPlaces] = useState<string[]>([]);

  return (
    <>
      <FormGroup title={t('Basic information')}>
        <FormInput
          label={t('Name')}
          icon={IconLetterCase}
          name="name"
          required
          maxLength={200}
          pattern=".*\S.*"
          placeholder={t('e.g. Terelj weekend')}
        />
        <FormInput
          label={t('Code')}
          icon={IconHash}
          name="code"
          maxLength={40}
          placeholder={t('Auto-generated from name and days')}
        />
        <TemplateChoice />
      </FormGroup>
      <div className="border-t">
        <SellingGroup currency={currency} />
      </div>
      <div className="divide-y rounded-lg border">
        <TourSection label={t('Destinations and category')} icon={IconMapPin}>
          <DestinationsPicker places={places} name="destinations" onChange={setPlaces} />
          <CategoryField defaultValue="" />
        </TourSection>
        <TourSection label={t('Description and images')} icon={IconNotes}>
          <FormTextarea
            label={t('Description')}
            icon={IconNotes}
            name="description"
            rows={4}
            maxLength={5000}
          />
          <ImageField name="imageIds" label={t('Tour images')} limit={20} thumbnail />
        </TourSection>
      </div>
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
      <FieldRows recordType="tms.tour" appliesTo={{}} values={values} onChange={setValues} />
      <p className="text-xs text-muted-foreground">
        {t('Tour builder opens next. You can publish there.')}
      </p>
    </ImageForm>
  );
};
