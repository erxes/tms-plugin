import { FormGroup } from '~/components/Forms.tsx';
import { ChannelRow } from '@/channels/ChannelScope.tsx';
import {
  IconCircleCheck,
  IconMap2,
  IconNotes,
  IconPlayerPause,
  IconPlayerPlay,
  IconTag,
  IconTrash,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type TRecordSlotProps, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { TranslatedDetails } from '~/components/TranslatedFields.tsx';
import { RecordDetails, useDismissRecord } from '~/components/RecordDetails.tsx';
import { useCanEdit } from '~/lib/access.tsx';
import { useEditItem } from '~/lib/editRecord.ts';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Field, Loaded, PanelTitle } from '~/components/Panel.tsx';
import { activeState, StatusBadge } from '~/components/StatusBadge.tsx';
import { PlaceEdit } from './PlaceForm.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { ImageField } from '@/tours/ImageField.tsx';
import { CATEGORIES, DESTINATIONS, type Place, type PlaceKind } from './kinds.ts';

const usePlace = (kind: PlaceKind, id: string) =>
  useQuery(kind.api.get.queryOptions({ input: { id } }));

const PlaceBody = ({ kind, place }: { kind: PlaceKind; place: Place }) => {
  const { t } = useTranslation('tms');

  return (
    <RecordDetails
      key={place.id}
      title={t('Basic information')}
      createdBy={place.createdBy}
      record={{ type: kind.recordType, id: place.id }}
      renderEdit={(done) => <PlaceEdit kind={kind} place={place} done={done} />}
    >
      <ChannelRow channelId={place.channelId} />
      <Field label="Name" icon={IconTag}>
        {place.name}
      </Field>
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={activeState(place)} />
      </Field>
      <Field label="Tours" icon={IconMap2}>
        {place.tours}
      </Field>
      {(place.description || place.imageId) && (
        <FormGroup title={t('Description and images')}>
          {place.description && (
            <Field label="Description" icon={IconNotes}>
              {place.description}
            </Field>
          )}
          {place.imageId && (
            <ImageField
              key={place.imageId}
              name="imageId"
              label={t('Picture')}
              limit={1}
              initial={[place.imageId]}
              disabled
            />
          )}
        </FormGroup>
      )}
      <TranslatedDetails item={place} />
    </RecordDetails>
  );
};

const useRemove = (kind: PlaceKind, place: Place) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const dismiss = useDismissRecord(kind.recordType);

  const remove = useMutation(
    kind.api.remove.mutationOptions(
      useAfterChange([kind.api.key()], dismiss, kind.api.get.queryKey({ input: { id: place.id } })),
    ),
  );

  return () =>
    void confirm({
      message: t('Delete {{name}}?', { name: place.name }),
      options: {
        description: t('Only one no tour uses can be deleted.'),
        okLabel: t('Delete'),
        variants: { ok: 'destructive' },
      },
    }).then(() => remove.mutate({ id: place.id }));
};

const Menu = ({ kind, place }: { kind: PlaceKind; place: Place }) => {
  const { t } = useTranslation('tms');
  const manage = useCanEdit('tms.tour.manage');
  const update = useMutation(kind.api.update.mutationOptions(useAfterChange([kind.api.key()])));
  const remove = useRemove(kind, place);

  const edit = useEditItem(kind.recordType, place.id);

  return (
    <MoreMenu
      items={[
        edit,
        {
          label: place.active ? t('Switch off') : t('Switch on'),
          icon: place.active ? IconPlayerPause : IconPlayerPlay,
          shown: manage,
          run: () => update.mutate({ id: place.id, active: !place.active }),
        },
        { label: t('Delete'), icon: IconTrash, shown: manage, run: remove, destructive: true },
      ]}
    />
  );
};

const slotsOf = (kind: PlaceKind) => ({
  Title: ({ contentId }: TRecordSlotProps) => (
    <PanelTitle
      query={usePlace(kind, contentId)}
      title={(place) => place.name}
      status={activeState}
    />
  ),
  Detail: ({ contentId }: TRecordSlotProps) => (
    <Loaded query={usePlace(kind, contentId)}>
      {(place) => <PlaceBody kind={kind} place={place} />}
    </Loaded>
  ),
  Actions: ({ contentId }: TRecordSlotProps) => {
    const place = usePlace(kind, contentId).data;

    return place ? <Menu kind={kind} place={place} /> : null;
  },
});

const destination = slotsOf(DESTINATIONS);

const category = slotsOf(CATEGORIES);

export const DestinationTitle = destination.Title;
export const DestinationDetail = destination.Detail;
export const DestinationActions = destination.Actions;
export const CategoryTitle = category.Title;
export const CategoryDetail = category.Detail;
export const CategoryActions = category.Actions;
