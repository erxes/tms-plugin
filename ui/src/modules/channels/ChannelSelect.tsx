import { useQuery } from '@tanstack/react-query';
import { IconShare } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { FormSelect } from '~/components/Forms.tsx';
import { text } from '~/lib/form.ts';
import { useChannelRecord } from './useChannel.ts';
import { withSaved } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

/** The office's own sales: no channel. */
export const OFFICE = 'office';

/** The channel a picked value names; the office is none. */
const channelIdOf = (value: string) => (value && value !== OFFICE ? value : null);

export const channelOf = (form: FormData) => channelIdOf(text(form, 'channelId'));

export const useChannelNames = () => {
  const channels = useQuery(orpc.channels.list.queryOptions({ input: { limit: 200 } }));

  return new Map((channels.data?.items ?? []).map((channel) => [channel.id, channel.name]));
};

export const useChannelsOf = (kind: string) => {
  const channels = useQuery(orpc.channels.list.queryOptions({ input: { limit: 200 } }));

  return (channels.data?.items ?? []).some((channel) => channel.active && channel.kind === kind);
};

/** The active channels to pick from, the one already chosen kept, and the office before them. */
const useChannelChoices = ({
  none,
  chosen,
  kind,
}: {
  none: string;
  chosen?: string | null;
  kind?: string;
}) => {
  const { t } = useTranslation('tms');

  const {
    items,
    channel: saved,
    error,
  } = useChannelRecord(chosen === OFFICE ? null : (chosen ?? null));

  const rows = withSaved(
    items.filter((channel) => channel.active && (kind === undefined || channel.kind === kind)),
    [saved],
  );

  const missing = chosen && chosen !== OFFICE && !rows.some((row) => row.id === chosen);

  return {
    options: [OFFICE, ...rows.map((row) => row.id), ...(missing ? [chosen] : [])],
    names: {
      [OFFICE]: none,
      ...(missing && { [chosen]: error ? t('No such channel') : t('Loading…') }),
      ...Object.fromEntries(
        rows.map((row) => [
          row.id,
          `${row.name} · ${t('{{percent}}% commission', { percent: row.commissionPercent })}`,
        ]),
      ),
    },
  };
};

export const ChannelSelect = ({
  label,
  none,
  defaultValue,
  kind,
}: {
  label: string;
  none: string;
  defaultValue?: string | null;
  kind?: string;
}) => (
  <FormSelect
    label={label}
    icon={IconShare}
    name="channelId"
    defaultValue={defaultValue ?? OFFICE}
    {...useChannelChoices({ none, chosen: defaultValue, kind })}
  />
);
