import { ADDON_LIBRARY } from '~/lib/records.ts';
import { ChannelRow } from '@/channels/ChannelScope.tsx';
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
import { type TRecordSlotProps, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { TranslatedDetails } from '~/components/TranslatedFields.tsx';
import { FormGroup } from '~/components/Forms.tsx';
import { RecordDetails, useDismissRecord } from '~/components/RecordDetails.tsx';
import { LibraryAddonEdit } from './LibraryAddonForm.tsx';
import { useCanEdit } from '~/lib/access.tsx';
import { useEditItem } from '~/lib/editRecord.ts';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Field, Loaded, PanelTitle } from '~/components/Panel.tsx';
import { activeState, StatusBadge } from '~/components/StatusBadge.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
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

  return (
    <RecordDetails
      key={item.id}
      title={t('Basic information')}
      createdBy={item.createdBy}
      record={{ type: ADDON_LIBRARY, id: item.id }}
      renderEdit={(done) => <LibraryAddonEdit item={item} done={done} />}
    >
      <ChannelRow channelId={item.channelId} />
      <Field label="Name" icon={IconTag}>
        {item.name}
      </Field>
      {item.description && (
        <Field label="Description" icon={IconNotes}>
          {item.description}
        </Field>
      )}
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={activeState(item)} />
      </Field>
      <FormGroup title={t('Selling')}>
        <Field label="Charged" icon={IconUsers}>
          {label(item.unit)}
        </Field>
        <Field label="Price" icon={IconCoins}>
          {money(item.price, item.currency)}
        </Field>
      </FormGroup>
      <TranslatedDetails item={item} />
    </RecordDetails>
  );
};

export const LibraryAddonDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useLibraryAddon(contentId)}>{(item) => <LibraryAddonBody item={item} />}</Loaded>
);

const useRemove = (item: LibraryAddon) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const dismiss = useDismissRecord(ADDON_LIBRARY);

  const remove = useMutation(
    orpc.addonLibrary.remove.mutationOptions(
      useAfterChange(
        [orpc.addonLibrary.key()],
        dismiss,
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
  const manage = useCanEdit('tms.tour.manage');
  const save = useSave(item.id);
  const remove = useRemove(item);

  const edit = useEditItem(ADDON_LIBRARY, item.id);

  return (
    <MoreMenu
      items={[
        edit,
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
