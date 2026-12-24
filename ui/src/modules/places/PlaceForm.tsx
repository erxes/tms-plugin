import { ChannelField } from '@/channels/ChannelScope.tsx';
import { channelOf } from '@/channels/ChannelSelect.tsx';
import { IconNotes, IconTag } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import type { TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { OptionalSection, MoreFields } from '~/components/OptionalSection.tsx';
import { FormGroup, FormInput, FormTextarea } from '~/components/Forms.tsx';
import { TranslatedFields, translationsOf } from '~/components/TranslatedFields.tsx';
import { useOwnLanguage } from '@/tours/languages.ts';
import { text, texts } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { ImageField, ImageForm } from '@/tours/ImageField.tsx';
import { orpc } from '~/orpc.ts';
import { CATEGORIES, DESTINATIONS, type Place, type PlaceKind } from './kinds.ts';

/** The record the member typed, with the picture they uploaded, if any. */
const placeOf = (form: FormData) => ({
  channelId: channelOf(form),
  name: text(form, 'name'),
  description: text(form, 'description'),
  imageId: texts(form, 'imageId')[0] ?? null,
  translations: translationsOf(form),
});

const PlaceFields = ({ kind, place }: { kind: PlaceKind; place?: Place }) => {
  const { t } = useTranslation('tms');
  const own = useOwnLanguage();

  return (
    <TranslatedFields item={place} own={own}>
      <FormGroup title={t('Basic information')}>
        <ChannelField channelId={place?.channelId} />
        <FormInput
          label={t('Name')}
          icon={IconTag}
          name="name"
          defaultValue={place?.name}
          placeholder={kind === DESTINATIONS ? t('e.g. Terelj National Park') : t('e.g. Hiking')}
          required
          maxLength={200}
        />
      </FormGroup>
      <MoreFields>
        <OptionalSection
          label={t('Description and images')}
          icon={IconNotes}
          filled={!!(place?.description || place?.imageId)}
        >
          <FormTextarea
            label={t('Description')}
            icon={IconNotes}
            name="description"
            rows={3}
            defaultValue={place?.description}
          />
          <ImageField
            name="imageId"
            label={t('Picture')}
            limit={1}
            initial={place?.imageId ? [place.imageId] : []}
          />
        </OptionalSection>
      </MoreFields>
    </TranslatedFields>
  );
};

export const PlaceEdit = ({
  kind,
  place,
  done,
}: {
  kind: PlaceKind;
  place: Place;
  done: () => void;
}) => {
  const update = useMutation(
    kind.api.update.mutationOptions(useAfterChange([kind.api.key(), orpc.tours.key()], done)),
  );

  return (
    <ImageForm
      save={(form) => update.mutate({ id: place.id, ...placeOf(form) })}
      error={update.error}
      pending={update.isPending}
      onCancel={done}
    >
      <PlaceFields kind={kind} place={place} />
    </ImageForm>
  );
};

const PlaceNew = ({ kind, onCreated, onCancel }: TRecordDraftProps & { kind: PlaceKind }) => {
  const { t } = useTranslation('tms');

  const create = useMutation(
    kind.api.create.mutationOptions(
      useAfterChange([kind.api.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
  );

  return (
    <ImageForm
      save={(form) => create.mutate(placeOf(form))}
      error={create.error}
      pending={create.isPending}
      submit={t(kind.create)}
      onCancel={onCancel}
    >
      <PlaceFields kind={kind} />
    </ImageForm>
  );
};

/** The side panel's form for a new destination. */
export const DestinationNew = (props: TRecordDraftProps) => (
  <PlaceNew kind={DESTINATIONS} {...props} />
);

/** The side panel's form for a new tour category. */
export const CategoryNew = (props: TRecordDraftProps) => <PlaceNew kind={CATEGORIES} {...props} />;
