import { IconCategory, IconCircleCheck, IconNotes, IconPercentage } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PanelSection, type TRecordSlotProps } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { MoreMenu } from '../components/MoreMenu.tsx';
import { Field, Loaded, PanelTitle, TabBody } from '../components/Panel.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Channel } from '../lib/api.ts';
import { label } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { ApiKeys } from './ApiKeys.tsx';
import { ChannelForm } from './ChannelForm.tsx';
import { Listings } from './Listings.tsx';

const useChannel = (id: string) => useQuery(orpc.channels.get.queryOptions({ input: { id } }));

export const ChannelTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle query={useChannel(contentId)} title={(channel) => channel.name} />
);

const Facts = ({ channel }: { channel: Channel }) => (
  <>
    <Field label="Kind" icon={IconCategory}>
      {label(channel.kind)}
    </Field>
    <Field label="Commission" icon={IconPercentage}>
      {`${channel.commissionPercent}%`}
    </Field>
    <Field label="Notes" icon={IconNotes}>
      {channel.notes}
    </Field>
  </>
);

const ChannelBody = ({ channel }: { channel: Channel }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <PanelSection title={t('Channel')}>
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={channel.active ? 'active' : 'inactive'} />
        <span className="text-xs text-muted-foreground">
          {t(
            'channel-off-hint',
            'A channel that is off sells nothing and its API keys stop working.',
          )}
        </span>
      </Field>
      {can('tms.channel.manage') ? (
        <ChannelForm key={new Date(channel.updatedAt).getTime()} channel={channel} />
      ) : (
        <Facts channel={channel} />
      )}
    </PanelSection>
  );
};

export const ChannelDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useChannel(contentId)}>{(channel) => <ChannelBody channel={channel} />}</Loaded>
);

const Switch = ({ channel }: { channel: Channel }) => {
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

/** The panel header's menu: switch the channel on or off. */
export const ChannelActions = ({ contentId }: TRecordSlotProps) => {
  const channel = useChannel(contentId);

  return channel.data ? <Switch channel={channel.data} /> : null;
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

const KeysOrLocked = ({ channel }: { channel: Channel }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  if (!can('tms.channel.manage')) {
    return <p className="text-xs text-muted-foreground">{t('You need the channel permission.')}</p>;
  }

  return <ApiKeys channel={channel} />;
};

export const ChannelKeysTab = tab(KeysOrLocked);
