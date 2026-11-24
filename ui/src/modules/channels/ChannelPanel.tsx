import {
  IconCategory,
  IconCircleCheck,
  IconExternalLink,
  IconLetterCase,
  IconNotes,
  IconPercentage,
  IconWorldWww,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, buttonVariants, PanelSection, type TRecordSlotProps } from 'erxes-ui';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CopyButton } from '~/components/CopyButton.tsx';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Editable, EditChoice, EditNumber, EditText } from '~/components/EditFields.tsx';
import { SaveForm } from '~/components/Forms.tsx';
import { Field, Loaded, MemberRow, PanelTitle, TabBody } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Channel, Inputs } from '~/lib/api.ts';
import { BOOKING_CHANNELS } from '~/lib/options.ts';
import { CHANNEL } from '~/lib/records.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { PortalAccess } from './PortalAccess.tsx';
import {
  choiceOf,
  NEW_PORTAL,
  PortalChoiceField,
  type PortalDraft,
  usePortals,
} from './PortalChoiceField.tsx';
import { Listings } from './Listings.tsx';

const useChannel = (id: string) => useQuery(orpc.channels.get.queryOptions({ input: { id } }));

export const ChannelTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle query={useChannel(contentId)} title={(channel) => channel.name} />
);

const PORTALS_PATH = '/settings/portals';

/** Picks another portal for the channel, or its first one. */
const ChangePortal = ({ channel, onDone }: { channel: Channel; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const [draft, setDraft] = useState<PortalDraft>({ ...NEW_PORTAL, name: channel.name });

  const change = useMutation(
    orpc.channels.setPortal.mutationOptions(useAfterChange([orpc.channels.key()], onDone)),
  );

  return (
    <SaveForm
      save={() => {
        const portal = choiceOf(draft, channel.name);

        if (portal) change.mutate({ id: channel.id, portal });
      }}
      error={change.error}
      pending={change.isPending}
      submit={channel.portalId ? t('Change portal') : t('Pick portal')}
      onCancel={onDone}
    >
      <PortalChoiceField
        value={draft}
        onChange={setDraft}
        channelName={channel.name}
        currentId={channel.portalId}
      />
    </SaveForm>
  );
};

/** The portal the channel's travellers sign in to, which website developers make keys for. */
const PortalField = ({ channel }: { channel: Channel }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { portalId } = channel;
  const canManage = can('tms.channel.manage');
  // Closed until the member opens it: its form puts the cursor in its first field.
  const [changing, setChanging] = useState(false);
  const portals = usePortals();
  const name = portals.data?.find((portal) => portal.id === portalId)?.name;

  return (
    <>
      <Field label="Portal" icon={IconWorldWww}>
        {portalId ? (
          <>
            {name && <span className="font-medium">{name}</span>}
            <code className="break-all text-xs">{portalId}</code>
            <CopyButton value={portalId} variant="ghost" />
          </>
        ) : (
          <span className="text-xs text-muted-foreground">
            {t(
              'no-portal',
              "No portal yet — travellers can't sign in and the website API has no portal keys until you pick one.",
            )}
          </span>
        )}
        <span className="text-xs text-muted-foreground">
          {t(
            'portal-hint',
            'Its name and web addresses are edited in Settings › Portals. Website developers send its key’s token as X-Portal-Token.',
          )}
        </span>
        <span className="flex flex-wrap gap-1.5">
          <Link
            to={portalId ? `${PORTALS_PATH}/${encodeURIComponent(portalId)}` : PORTALS_PATH}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            <IconExternalLink />
            {t('Open in Settings › Portals')}
          </Link>
          {canManage && !changing && (
            <Button type="button" size="sm" variant="outline" onClick={() => setChanging(true)}>
              {portalId ? t('Change portal') : t('Pick portal')}
            </Button>
          )}
        </span>
      </Field>
      {canManage && changing && (
        <ChangePortal channel={channel} onDone={() => setChanging(false)} />
      )}
    </>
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
      <PortalField channel={channel} />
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
