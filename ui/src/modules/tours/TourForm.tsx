import type { Tour } from '~/lib/api.ts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { IconNotes, IconMapPin } from '@tabler/icons-react';
import { type TDataValue, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useRecordNavigation } from '~/lib/recordNavigation.ts';
import { OptionalSection, MoreFields } from '~/components/OptionalSection.tsx';
import { FormTextarea } from '~/components/Forms.tsx';
import { optional, text, texts } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { SellingGroup, sellingFieldsOf } from './SellingGroup.tsx';
import { TourGroup, basicsOf } from './TourBasics.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { ImageField, ImageForm } from './ImageField.tsx';
import { FieldRows } from '@/fields/FieldRows.tsx';
import { CategoryField, DestinationsPicker } from '@/places/PlaceFields.tsx';

const optionsOf = (form: FormData) => ({
  destinations: texts(form, 'destinations'),
  category: text(form, 'category'),
  description: text(form, 'description'),
});

const fieldsOf = (form: FormData) => ({
  name: text(form, 'name'),
  imageIds: texts(form, 'imageIds'),
  code: optional(form, 'code') ?? undefined,
  itineraryTemplateId: optional(form, 'itineraryTemplateId') ?? undefined,
  durationDays: Number(text(form, 'durationDays')),
  ...sellingFieldsOf(form),
  ...optionsOf(form),
});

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
      <TourGroup />
      <SellingGroup currency={settings.data?.defaultCurrency ?? undefined} />
      <TourOptions />
      <FieldRows recordType="tms.tour" appliesTo={{}} values={values} onChange={setValues} />
      <p className="text-xs text-muted-foreground">
        {t('Tour builder opens next. You can publish there.')}
      </p>
    </ImageForm>
  );
};

const TourOptions = ({ tour, images }: { tour?: Tour; images?: string[] }) => {
  const { t } = useTranslation('tms');
  const [places, setPlaces] = useState<string[]>(tour?.destinations ?? []);

  return (
    <MoreFields>
      <OptionalSection
        filled={!!(places.length || tour?.category)}
        label={t('Destinations and category')}
        icon={IconMapPin}
      >
        <DestinationsPicker places={places} name="destinations" onChange={setPlaces} />
        <CategoryField defaultValue={tour?.category ?? ''} />
      </OptionalSection>
      <OptionalSection
        filled={!!(tour?.description || images?.length)}
        label={tour && !images ? t('Description') : t('Description and images')}
        icon={IconNotes}
      >
        <FormTextarea
          label={t('Description')}
          icon={IconNotes}
          name="description"
          defaultValue={tour?.description}
          rows={4}
          maxLength={5000}
        />
        {(!tour || images) && (
          <ImageField
            initial={images}
            name="imageIds"
            label={t('Tour images')}
            limit={20}
            thumbnail
          />
        )}
      </OptionalSection>
    </MoreFields>
  );
};

export const TourEdit = ({ tour, done }: { tour: Tour; done: () => void }) => {
  const images = useQuery({
    ...orpc.tours.images.queryOptions({ input: { id: tour.id } }),
    enabled: !!tour.productId,
  });

  const initial = tour.productId ? images.data : undefined;

  const update = useMutation(
    orpc.tours.update.mutationOptions(
      useAfterChange([orpc.tours.key(), orpc.destinations.key(), orpc.tourCategories.key()], done),
    ),
  );

  return (
    <ImageForm
      save={(form) => {
        const imageIds = texts(form, 'imageIds');

        const changed =
          initial &&
          (initial.length !== imageIds.length ||
            initial.some((id, index) => id !== imageIds[index]));

        update.mutate({
          id: tour.id,
          ...basicsOf(form),
          ...optionsOf(form),
          ...(changed && { imageIds }),
        });
      }}
      onCancel={done}
      error={update.error}
      pending={update.isPending}
    >
      <TourGroup tour={tour} />
      <SellingGroup tour={tour} />
      <TourOptions tour={tour} images={initial} />
      <ErrorText error={images.error} />
    </ImageForm>
  );
};
