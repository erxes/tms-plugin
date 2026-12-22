import { EditChannel } from '@/channels/ChannelScope.tsx';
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
import { PanelSection, type TRecordSlotProps, useConfirm, useRecordPanel } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Editable, EditText } from '~/components/EditFields.tsx';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Field, Loaded, MemberRow, PanelTitle } from '~/components/Panel.tsx';
import { activeState, StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Inputs } from '~/lib/api.ts';
import { texts } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { ImageField, ImageForm } from '@/tours/ImageField.tsx';
import { CATEGORIES, DESTINATIONS, type Place, type PlaceKind } from './kinds.ts';

type Changes = Omit<Inputs['destinations']['update'], 'id'>;

const usePlace = (kind: PlaceKind, id: string) =>
  useQuery(kind.api.get.queryOptions({ input: { id } }));

const useSave = (kind: PlaceKind, id: string) => {
  const update = useMutation(kind.api.update.mutationOptions(useAfterChange([kind.api.key()])));

  return { save: (changes: Changes) => update.mutate({ id, ...changes }), update };
};

/** The record's one picture: uploaded, swapped or taken off, then saved. */
const PictureSection = ({ kind, place }: { kind: PlaceKind; place: Place }) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const { save, update } = useSave(kind, place.id);
  const [round, setRound] = useState(0);
  const editable = can('tms.tour.manage') && !readOnly;

  const field = (
    <ImageField
      key={`${place.imageId ?? ''}-${round}`}
      name="imageId"
      label={t('Picture')}
      limit={1}
      hideLabel
      initial={place.imageId ? [place.imageId] : []}
      disabled={!editable}
    />
  );

  return (
    <PanelSection title={t('Picture')}>
      {editable ? (
        <ImageForm
          inline
          save={(form) => save({ imageId: texts(form, 'imageId')[0] ?? null })}
          pending={update.isPending}
          error={update.error}
          submit={t('Save picture')}
          onCancel={() => setRound(round + 1)}
        >
          {field}
        </ImageForm>
      ) : (
        field
      )}
    </PanelSection>
  );
};

const PlaceBody = ({ kind, place }: { kind: PlaceKind; place: Place }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { save } = useSave(kind, place.id);
  const scope = `${kind.recordType}.${place.id}`;

  return (
    <>
      <PanelSection title={t(kind.one)}>
        <Field label="Status" icon={IconCircleCheck}>
          <StatusBadge status={activeState(place)} />
        </Field>
        <Editable editable={can('tms.tour.manage')}>
          <EditChannel
            scope={scope}
            channelId={place.channelId}
            onSave={(channelId) => save({ channelId })}
          />
          <EditText
            label="Name"
            icon={IconTag}
            scope={`${scope}.name`}
            value={place.name}
            onSave={(name) => save({ name })}
          />
          <EditText
            label="Description"
            icon={IconNotes}
            scope={`${scope}.description`}
            value={place.description}
            onSave={(description) => save({ description })}
          />
        </Editable>
        <Field label="Tours" icon={IconMap2}>
          <span className="text-sm tabular-nums">{place.tours}</span>
        </Field>
        <MemberRow label="Created by" memberId={place.createdBy} />
      </PanelSection>
      <PictureSection kind={kind} place={place} />
    </>
  );
};

const useRemove = (kind: PlaceKind, place: Place) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const panel = useRecordPanel();

  const remove = useMutation(
    kind.api.remove.mutationOptions(
      useAfterChange(
        [kind.api.key()],
        () => panel?.dismiss(),
        kind.api.get.queryKey({ input: { id: place.id } }),
      ),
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
  const manage = useAccess().can('tms.tour.manage');
  const { save } = useSave(kind, place.id);
  const remove = useRemove(kind, place);

  return (
    <MoreMenu
      items={[
        {
          label: place.active ? t('Switch off') : t('Switch on'),
          icon: place.active ? IconPlayerPause : IconPlayerPlay,
          shown: manage,
          run: () => save({ active: !place.active }),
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
