import { RecordDetails } from '~/components/RecordDetails.tsx';
import { ChannelEdit } from './ChannelForm.tsx';
import {
  IconCategory,
  IconCircleCheck,
  IconCreditCard,
  IconLetterCase,
  IconNotes,
  IconPercentage,
  IconPlayerPause,
  IconPlayerPlay,
  IconWorldWww,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type TRecordSlotProps } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Editable, EditChoice, EditNumber, EditText } from '~/components/EditFields.tsx';
import { Field, Loaded, MemberRow, PanelTitle, TabBody } from '~/components/Panel.tsx';
import { EditTerms } from '~/components/PaymentTerms.tsx';
import { activeState, StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Channel, Inputs } from '~/lib/api.ts';
import { BOOKING_CHANNELS } from '~/lib/options.ts';
import { CHANNEL } from '~/lib/records.ts';
import { useEditItem } from '~/lib/editRecord.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { usePortals } from './PortalChoiceField.tsx';
import { Listings } from './Listings.tsx';

const useChannel = (id: string) => useQuery(orpc.channels.get.queryOptions({ input: { id } }));

export const ChannelTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle
    query={useChannel(contentId)}
    title={(channel) => channel.name}
    status={activeState}
  />
);

/** The channel's portal in one line, with the way to the page where it is changed. */
const PortalField = ({ channel }: { channel: Channel }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { portalId } = channel;
  const portals = usePortals();
  const name = portals.data?.find((portal) => portal.id === portalId)?.name;

  return (
    <Field label="Portal" icon={IconWorldWww}>
      <span className={portalId ? 'font-medium' : 'text-muted-foreground'}>
        {portalId ? (name ?? portalId) : t('No portal yet')}
      </span>
      {can('tms.channel.manage') && (
        <>
          <span aria-hidden className="text-muted-foreground">
            ·
          </span>
          <Link
            to={`/tms/settings/website?channel=${encodeURIComponent(channel.id)}`}
            className="text-primary-text underline underline-offset-2"
          >
            {t('Website API settings')}
          </Link>
        </>
      )}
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

  const currency = useQuery(orpc.settings.get.queryOptions()).data?.defaultCurrency ?? 'MNT';

  return (
    <RecordDetails
      key={channel.id}
      title={t('Basic information')}
      record={{ type: CHANNEL, id: channel.id }}
      renderEdit={(done) => <ChannelEdit channel={channel} done={done} />}
    >
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={activeState(channel)} />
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
        <EditTerms
          label="Payments"
          icon={IconCreditCard}
          scope={`${scope}.paymentTerms`}
          value={channel.paymentTerms}
          currency={currency}
          fallback={t("the tour's terms")}
          onSave={(paymentTerms) => save({ paymentTerms })}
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
    </RecordDetails>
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

  const edit = useEditItem(CHANNEL, channel.id);

  return (
    <MoreMenu
      items={[
        edit,
        {
          label: channel.active ? t('Switch off') : t('Switch on'),
          icon: channel.active ? IconPlayerPause : IconPlayerPlay,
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
