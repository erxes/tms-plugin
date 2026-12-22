import { EditChannel } from '@/channels/ChannelScope.tsx';
import {
  IconCircleCheck,
  IconCoins,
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
import { EditChoice, Editable, EditMoney, EditText } from '~/components/EditFields.tsx';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Field, Loaded, MemberRow, PanelTitle } from '~/components/Panel.tsx';
import { activeState, StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { CURRENCY_CODES } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { ADDON_UNITS } from '~/lib/options.ts';
import { ADDON_LIBRARY } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

export type LibraryAddon = Outputs['addonLibrary']['get'];

type Changes = Omit<Inputs['addonLibrary']['update'], 'id'>;

const useLibraryAddon = (id: string) =>
  useQuery(orpc.addonLibrary.get.queryOptions({ input: { id } }));

const useSave = (id: string) => {
  const update = useMutation(
    orpc.addonLibrary.update.mutationOptions(useAfterChange([orpc.addonLibrary.key()])),
  );

  return (changes: Changes) => update.mutate({ id, ...changes });
};

export const LibraryAddonTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle query={useLibraryAddon(contentId)} title={(item) => item.name} status={activeState} />
);

const LibraryAddonBody = ({ item }: { item: LibraryAddon }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const save = useSave(item.id);
  const scope = `${ADDON_LIBRARY}.${item.id}`;

  return (
    <PanelSection title={t('Library add-on')}>
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={activeState(item)} />
      </Field>
      <Editable editable={can('tms.tour.manage')}>
        <EditChannel
          scope={scope}
          channelId={item.channelId}
          onSave={(channelId) => save({ channelId })}
        />
        <EditText
          label="Name"
          icon={IconTag}
          scope={`${scope}.name`}
          value={item.name}
          onSave={(name) => save({ name })}
        />
        <EditText
          label="Description"
          icon={IconNotes}
          scope={`${scope}.description`}
          value={item.description}
          onSave={(description) => save({ description })}
        />
        <EditChoice
          label="Charged"
          icon={IconUsers}
          scope={`${scope}.unit`}
          value={item.unit}
          options={ADDON_UNITS}
          onSave={(unit) => save({ unit })}
        />
        <EditMoney
          label="Price"
          icon={IconCoins}
          scope={`${scope}.price`}
          value={item.price}
          currency={item.currency}
          onSave={(price) => save({ price })}
        />
        <EditChoice
          label="Currency"
          icon={IconCoins}
          scope={`${scope}.currency`}
          value={item.currency}
          options={CURRENCY_CODES}
          onSave={(currency) => save({ currency })}
        />
      </Editable>
      <MemberRow label="Created by" memberId={item.createdBy} />
    </PanelSection>
  );
};

export const LibraryAddonDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useLibraryAddon(contentId)}>{(item) => <LibraryAddonBody item={item} />}</Loaded>
);

const useRemove = (item: LibraryAddon) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const panel = useRecordPanel();

  const remove = useMutation(
    orpc.addonLibrary.remove.mutationOptions(
      useAfterChange(
        [orpc.addonLibrary.key()],
        () => panel?.dismiss(),
        orpc.addonLibrary.get.queryKey({ input: { id: item.id } }),
      ),
    ),
  );

  return () =>
    void confirm({
      message: t('Delete {{name}}?', { name: item.name }),
      options: {
        description: t('Tours that took it keep their own copy.'),
        okLabel: t('Delete'),
        variants: { ok: 'destructive' },
      },
    }).then(() => remove.mutate({ id: item.id }));
};

const Menu = ({ item }: { item: LibraryAddon }) => {
  const { t } = useTranslation('tms');
  const manage = useAccess().can('tms.tour.manage');
  const save = useSave(item.id);
  const remove = useRemove(item);

  return (
    <MoreMenu
      items={[
        {
          label: item.active ? t('Switch off') : t('Switch on'),
          icon: item.active ? IconPlayerPause : IconPlayerPlay,
          shown: manage,
          run: () => save({ active: !item.active }),
        },
        { label: t('Delete'), icon: IconTrash, shown: manage, run: remove, destructive: true },
      ]}
    />
  );
};

export const LibraryAddonActions = ({ contentId }: TRecordSlotProps) => {
  const item = useLibraryAddon(contentId).data;

  return item ? <Menu item={item} /> : null;
};
