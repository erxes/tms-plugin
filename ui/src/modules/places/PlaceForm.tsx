import { ChannelField } from '@/channels/ChannelScope.tsx';
import { channelOf } from '@/channels/ChannelSelect.tsx';
import { IconNotes, IconTag } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import type { TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { OptionalSection, MoreFields } from '~/components/OptionalSection.tsx';
import { FormGroup, FormInput, FormTextarea } from '~/components/Forms.tsx';
import { text, texts } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { ImageField, ImageForm } from '@/tours/ImageField.tsx';
import { CATEGORIES, DESTINATIONS, type PlaceKind } from './kinds.ts';

/** The record the member typed, with the picture they uploaded, if any. */
const placeOf = (form: FormData) => ({
  channelId: channelOf(form),
  name: text(form, 'name'),
  description: text(form, 'description'),
  imageId: texts(form, 'imageId')[0] ?? null,
});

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
      <FormGroup title={t('Basic information')}>
        <ChannelField />
        <FormInput
          label={t('Name')}
          icon={IconTag}
          name="name"
          placeholder={kind === DESTINATIONS ? t('e.g. Terelj National Park') : t('e.g. Hiking')}
          required
          maxLength={200}
        />
      </FormGroup>
      <MoreFields>
        <OptionalSection label={t('Description and images')} icon={IconNotes}>
          <FormTextarea label={t('Description')} icon={IconNotes} name="description" rows={3} />
          <ImageField name="imageId" label={t('Picture')} limit={1} />
        </OptionalSection>
      </MoreFields>
    </ImageForm>
  );
};

/** The side panel's form for a new destination. */
export const DestinationNew = (props: TRecordDraftProps) => (
  <PlaceNew kind={DESTINATIONS} {...props} />
);

/** The side panel's form for a new tour category. */
export const CategoryNew = (props: TRecordDraftProps) => <PlaceNew kind={CATEGORIES} {...props} />;
