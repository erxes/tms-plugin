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
import { PanelSection, type TRecordSlotProps, useConfirm, useRecordPanel } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { EditChoice, Editable, EditMoney, EditNumber, EditText } from '~/components/EditFields.tsx';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Field, Loaded, PanelTitle, RecordLink } from '~/components/Panel.tsx';
import { activeState, StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Inputs, Outputs, Tour } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { ADDON_UNITS } from '~/lib/options.ts';
import { TOUR, TOUR_ADDON } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Addon = Outputs['addons']['get'];

type Changes = Omit<Inputs['addons']['update'], 'id'>;

const useAddon = (id: string) => useQuery(orpc.addons.get.queryOptions({ input: { id } }));

const useSave = (id: string) => {
  const update = useMutation(
    orpc.addons.update.mutationOptions(useAfterChange([orpc.addons.key()])),
  );

  return (changes: Changes) => update.mutate({ id, ...changes });
};

/** A limit or day of 0 is none. */
const orNone = (value: number) => (value > 0 ? value : null);

export const AddonTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle query={useAddon(contentId)} title={(addon) => addon.name} status={activeState} />
);

const AddonRows = ({ tour, addon }: { tour: Tour; addon: Addon }) => {
  const save = useSave(addon.id);
  const scope = `${TOUR_ADDON}.${addon.id}`;

  return (
    <>
      <EditText
        label="Name"
        icon={IconTag}
        scope={`${scope}.name`}
        value={addon.name}
        onSave={(name) => save({ name })}
      />
      <EditText
        label="Description"
        icon={IconNotes}
        scope={`${scope}.description`}
        value={addon.description}
        onSave={(description) => save({ description })}
      />
      <EditMoney
        label="Price"
        icon={IconCoins}
        scope={`${scope}.price`}
        value={addon.price}
        currency={tour.currency}
        onSave={(price) => save({ price })}
      />
      <EditChoice
        label="Charged"
        icon={IconUsers}
        scope={`${scope}.unit`}
        value={addon.unit}
        options={ADDON_UNITS}
        onSave={(unit) => save({ unit })}
      />
      <EditNumber
        label="Day"
        icon={IconCalendar}
        scope={`${scope}.dayNumber`}
        value={addon.dayNumber}
        onSave={(dayNumber) => save({ dayNumber: orNone(dayNumber) })}
      />
      <EditNumber
        label="At most"
        icon={IconHash}
        scope={`${scope}.maxQuantity`}
        value={addon.maxQuantity}
        onSave={(maxQuantity) => save({ maxQuantity: orNone(maxQuantity) })}
      />
      <EditNumber
        label="Order"
        icon={IconListNumbers}
        scope={`${scope}.position`}
        value={addon.position}
        onSave={(position) => save({ position: Math.max(0, position) })}
      />
    </>
  );
};

const AddonBody = ({ tour, addon }: { tour: Tour; addon: Addon }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <PanelSection title={t('Add-on')}>
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={activeState(addon)} />
      </Field>
      <Field label="Tour" icon={IconMap2}>
        <RecordLink contentType={TOUR} contentId={tour.id}>
          {tour.name}
        </RecordLink>
      </Field>
      <Editable editable={can('tms.tour.manage')}>
        <AddonRows tour={tour} addon={addon} />
      </Editable>
    </PanelSection>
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
  const panel = useRecordPanel();

  const remove = useMutation(
    orpc.addons.remove.mutationOptions(
      useAfterChange(
        [orpc.addons.key()],
        () => panel?.dismiss(),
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
  const manage = useAccess().can('tms.tour.manage');
  const save = useSave(addon.id);
  const remove = useRemove(addon);

  return (
    <MoreMenu
      items={[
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
