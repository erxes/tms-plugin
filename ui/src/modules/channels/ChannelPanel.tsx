import {
  IconCategory,
  IconCircleCheck,
  IconId,
  IconLetterCase,
  IconNotes,
  IconPercentage,
  IconWorldWww,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PanelSection, Select, type TRecordSlotProps } from 'erxes-ui';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CopyButton } from '~/components/CopyButton.tsx';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Editable, EditChoice, EditList, EditNumber, EditText } from '~/components/EditFields.tsx';
import { Field, Loaded, MemberRow, PanelTitle, TabBody } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Channel, Inputs } from '~/lib/api.ts';
import { BOOKING_CHANNELS } from '~/lib/options.ts';
import { CHANNEL } from '~/lib/records.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { PortalAccess } from './PortalAccess.tsx';
import { Listings } from './Listings.tsx';

const useChannel = (id: string) => useQuery(orpc.channels.get.queryOptions({ input: { id } }));

export const ChannelTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle query={useChannel(contentId)} title={(channel) => channel.name} />
);

/** The channel's portal in core, which website developers make keys for. */
const PortalId = ({ portalId }: { portalId: string | null }) => {
  const { t } = useTranslation('tms');

  return (
    <Field label="Portal id" icon={IconId}>
      {portalId ? (
        <>
          <code className="break-all text-xs">{portalId}</code>
          <CopyButton value={portalId} variant="ghost" />
        </>
      ) : (
        <span className="text-xs text-muted-foreground">
          {t('portal-id-pending', 'erxes has not saved this portal yet. Open the channel again.')}
        </span>
      )}
      <span className="text-xs text-muted-foreground">
        {t(
          'portal-id-hint',
          'For website developers: travellers sign in to this portal, with its key’s token as X-Portal-Token, only on the web addresses below.',
        )}
      </span>
    </Field>
  );
};

/** A portal made in Settings › Portals that has no channel on it takes this one, and back. */
const PortalSharing = ({ channel }: { channel: Channel }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [portalId, setPortalId] = useState('');
  const canManage = can('tms.channel.manage');

  const list = useQuery({
    ...orpc.channels.portals.queryOptions({ input: { id: channel.id } }),
    enabled: canManage && !channel.portalShared,
  });

  const attach = useMutation(
    orpc.channels.attach.mutationOptions(useAfterChange([orpc.channels.key()])),
  );

  const detach = useMutation(
    orpc.channels.detach.mutationOptions(useAfterChange([orpc.channels.key()])),
  );

  if (channel.portalShared) {
    return (
      <Field label={t('shared-portal', 'Shared portal')} icon={IconId}>
        <span className="text-xs text-muted-foreground">
          {t(
            'shared-portal-hint',
            'This channel shares a portal made in Settings › Portals. Its web addresses and sign-in are managed there, and travellers sign in once for every plugin on it.',
          )}
        </span>
        {canManage && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={detach.isPending}
            onClick={() => detach.mutate({ id: channel.id })}
          >
            {t('portal-detach', 'Take the channel off the portal')}
          </Button>
        )}
      </Field>
    );
  }

  const free = (list.data ?? []).filter((portal) => !portal.plugins.includes('tms'));

  // Nothing to pick while the portals load, when they fail, or when each has a channel.
  if (!canManage || !free.length) return null;

  return (
    <Field label={t('share-portal', 'Share a portal')} icon={IconId}>
      <span className="text-xs text-muted-foreground">
        {t(
          'share-portal-hint',
          'Put this channel on a portal made in Settings › Portals, and travellers sign in once for every plugin on it. Its web addresses move to Settings › Portals.',
        )}
      </span>
      <div className="flex items-center gap-2">
        <Select value={portalId} onValueChange={setPortalId}>
          <Select.Trigger
            variant="bordered"
            className="max-w-xs"
            aria-label={t('share-portal', 'Share a portal')}
          >
            <Select.Value placeholder={t('pick-portal', 'Pick a portal')} />
          </Select.Trigger>
          <Select.Content>
            {free.map((portal) => (
              <Select.Item key={portal.id} value={portal.id}>
                {portal.name}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
        <Button
          type="button"
          size="sm"
          disabled={!portalId || attach.isPending}
          onClick={() => attach.mutate({ id: channel.id, portalId })}
        >
          {t('use-portal', 'Use this portal')}
        </Button>
      </div>
    </Field>
  );
};

const ChannelBody = ({ channel }: { channel: Channel }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const scope = `${CHANNEL}.${channel.id}`;

  const update = useMutation(
    orpc.channels.update.mutationOptions(useAfterChange([orpc.channels.key()])),
  );

  const save = (fields: Omit<Inputs['channels']['update'], 'id'>) =>
    update.mutate({ id: channel.id, ...fields });

  return (
    <PanelSection title={t('Channel')}>
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={channel.active ? 'active' : 'inactive'} />
        <span className="text-xs text-muted-foreground">
          {t(
            'channel-off-hint',
            'A channel that is off sells nothing and its portal stops calling.',
          )}
        </span>
      </Field>
      <Editable editable={can('tms.channel.manage')}>
        <EditText
          label="Name"
          icon={IconLetterCase}
          scope={`${scope}.name`}
          value={channel.name}
          onSave={(name) => save({ name })}
        />
        <EditChoice
          label="Kind"
          icon={IconCategory}
          scope={`${scope}.kind`}
          value={channel.kind}
          options={BOOKING_CHANNELS}
          onSave={(kind) => save({ kind })}
        />
        <EditNumber
          label="Commission"
          icon={IconPercentage}
          scope={`${scope}.commissionPercent`}
          value={channel.commissionPercent}
          format={(percent) => `${percent}%`}
          onSave={(percent) => save({ commissionPercent: percent })}
        />
        <EditText
          label="Notes"
          icon={IconNotes}
          scope={`${scope}.notes`}
          value={channel.notes}
          onSave={(notes) => save({ notes })}
        />
      </Editable>
      <PortalId portalId={channel.portalId} />
      {!channel.portalShared && (
        <Editable editable={can('tms.channel.manage')}>
          <EditList
            label="Web addresses"
            icon={IconWorldWww}
            scope={`${scope}.origins`}
            value={channel.origins}
            onSave={(origins) => save({ origins })}
          />
        </Editable>
      )}
      <PortalSharing channel={channel} />
      <MemberRow label="Created by" memberId={channel.createdBy} />
    </PanelSection>
  );
};

export const ChannelDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useChannel(contentId)}>{(channel) => <ChannelBody channel={channel} />}</Loaded>
);

const ChannelMenu = ({ channel }: { channel: Channel }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  const update = useMutation(
    orpc.channels.update.mutationOptions(useAfterChange([orpc.channels.key()])),
  );

  return (
    <MoreMenu
      items={[
        {
          label: channel.active ? t('Switch off') : t('Switch on'),
          shown: can('tms.channel.manage'),
          run: () => update.mutate({ id: channel.id, active: !channel.active }),
          destructive: channel.active,
        },
      ]}
    />
  );
};

export const ChannelActions = ({ contentId }: TRecordSlotProps) => {
  const channel = useChannel(contentId);

  return channel.data ? <ChannelMenu channel={channel.data} /> : null;
};

const tab =
  (Body: (props: { channel: Channel }) => ReactNode) =>
  ({ contentId }: TRecordSlotProps) => (
    <Loaded query={useChannel(contentId)}>
      {(channel) => (
        <TabBody>
          <Body channel={channel} />
        </TabBody>
      )}
    </Loaded>
  );

export const ChannelListingsTab = tab(Listings);

const AccessOrLocked = ({ channel }: { channel: Channel }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  if (!can('tms.channel.manage')) {
    return <p className="text-xs text-muted-foreground">{t('You need the channel permission.')}</p>;
  }

  return <PortalAccess channel={channel} />;
};

export const ChannelPortalTab = tab(AccessOrLocked);
