import {
  IconCalendar,
  IconCircleCheck,
  IconCoins,
  IconHash,
  IconListNumbers,
  IconMap2,
  IconNotes,
  IconPlayerPause,
  IconPlayerPlay,
  IconTag,
  IconTrash,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type TRecordSlotProps, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { TranslatedDetails } from '~/components/TranslatedFields.tsx';
import { RecordDetails, useDismissRecord } from '~/components/RecordDetails.tsx';
import { FormGroup } from '~/components/Forms.tsx';
import { AddonEdit } from './AddonForm.tsx';
import { useCanEdit } from '~/lib/access.tsx';
import { useEditItem } from '~/lib/editRecord.ts';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Field, Loaded, PanelTitle, RecordLink } from '~/components/Panel.tsx';
import { activeState, StatusBadge } from '~/components/StatusBadge.tsx';
import type { Inputs, Outputs, Tour } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { label, money } from '~/lib/format.ts';
import { TOUR, TOUR_ADDON } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

export type Addon = Outputs['addons']['get'];

type Changes = Omit<Inputs['addons']['update'], 'id'>;

const useAddon = (id: string) => useQuery(orpc.addons.get.queryOptions({ input: { id } }));

const useSave = (id: string) => {
  const update = useMutation(
    orpc.addons.update.mutationOptions(useAfterChange([orpc.addons.key()])),
  );

  return (changes: Changes) => update.mutate({ id, ...changes });
};

export const AddonTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle query={useAddon(contentId)} title={(addon) => addon.name} status={activeState} />
);

const AddonBody = ({ tour, addon }: { tour: Tour; addon: Addon }) => {
  const { t } = useTranslation('tms');

  return (
    <RecordDetails
      key={addon.id}
      title={t('Basic information')}
      record={{ type: TOUR_ADDON, id: addon.id }}
      renderEdit={(done) => <AddonEdit tour={tour} addon={addon} done={done} />}
    >
      <Field label="Tour" icon={IconMap2}>
        <RecordLink contentType={TOUR} contentId={tour.id}>
          {tour.name}
        </RecordLink>
      </Field>
      <Field label="Name" icon={IconTag}>
        {addon.name}
      </Field>
      {addon.description && (
        <Field label="Description" icon={IconNotes}>
          {addon.description}
        </Field>
      )}
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={activeState(addon)} />
      </Field>
      <FormGroup title={t('Selling')}>
        <Field label="Price" icon={IconCoins}>
          {money(addon.price, tour.currency)}
        </Field>
        <Field label="Charged" icon={IconUsers}>
          {label(addon.unit)}
        </Field>
      </FormGroup>
      {!!(addon.dayNumber ?? addon.maxQuantity ?? addon.position) && (
        <FormGroup title={t('Day, quantity and order')}>
          {addon.dayNumber !== null && (
            <Field label="Day" icon={IconCalendar}>
              {addon.dayNumber}
            </Field>
          )}
          {addon.maxQuantity !== null && (
            <Field label="At most" icon={IconHash}>
              {addon.maxQuantity}
            </Field>
          )}
          <Field label="Order" icon={IconListNumbers}>
            {addon.position}
          </Field>
        </FormGroup>
      )}
      <TranslatedDetails item={addon} />
    </RecordDetails>
  );
};

const AddonOfTour = ({ addon }: { addon: Addon }) => (
  <Loaded query={useQuery(orpc.tours.get.queryOptions({ input: { id: addon.tourId } }))}>
    {(tour) => <AddonBody tour={tour} addon={addon} />}
  </Loaded>
);

export const AddonDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useAddon(contentId)}>{(addon) => <AddonOfTour addon={addon} />}</Loaded>
);

const useRemove = (addon: Addon) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const dismiss = useDismissRecord(TOUR);

  const remove = useMutation(
    orpc.addons.remove.mutationOptions(
      useAfterChange(
        [orpc.addons.key()],
        dismiss,
        orpc.addons.get.queryKey({ input: { id: addon.id } }),
      ),
    ),
  );

  return () =>
    void confirm({
      message: t('Remove {{name}}?', { name: addon.name }),
      options: { okLabel: t('Remove'), variants: { ok: 'destructive' } },
    }).then(() => remove.mutate({ id: addon.id }));
};

const Menu = ({ addon }: { addon: Addon }) => {
  const { t } = useTranslation('tms');
  const manage = useCanEdit('tms.tour.manage');
  const save = useSave(addon.id);
  const remove = useRemove(addon);

  const edit = useEditItem(TOUR_ADDON, addon.id);

  return (
    <MoreMenu
      items={[
        edit,
        {
          label: addon.active ? t('Switch off') : t('Switch on'),
          icon: addon.active ? IconPlayerPause : IconPlayerPlay,
          shown: manage,
          run: () => save({ active: !addon.active }),
        },
        { label: t('Remove'), icon: IconTrash, shown: manage, run: remove, destructive: true },
      ]}
    />
  );
};

export const AddonActions = ({ contentId }: TRecordSlotProps) => {
  const addon = useAddon(contentId).data;

  return addon ? <Menu addon={addon} /> : null;
};
