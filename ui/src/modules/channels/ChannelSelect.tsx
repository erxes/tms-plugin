import { useQuery } from '@tanstack/react-query';
import { IconShare } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { FormSelect } from '~/components/Forms.tsx';
import { text } from '~/lib/form.ts';
import { withSaved } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

const OFFICE = 'office';

export const channelOf = (form: FormData) => {
  const value = text(form, 'channelId');

  return value && value !== OFFICE ? value : null;
};

export const useChannelNames = () => {
  const channels = useQuery(orpc.channels.list.queryOptions({ input: { limit: 200 } }));

  return new Map((channels.data?.items ?? []).map((channel) => [channel.id, channel.name]));
};

export const useChannelsOf = (kind: string) => {
  const channels = useQuery(orpc.channels.list.queryOptions({ input: { limit: 200 } }));

  return (channels.data?.items ?? []).some((channel) => channel.active && channel.kind === kind);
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
}) => {
  const { t } = useTranslation('tms');
  const channels = useQuery(orpc.channels.list.queryOptions({ input: { limit: 200 } }));

  const saved = useQuery({
    ...orpc.channels.get.queryOptions({ input: { id: defaultValue ?? '' } }),
    enabled: Boolean(defaultValue),
  });

  const rows = withSaved(
    (channels.data?.items ?? []).filter(
      (channel) => channel.active && (kind === undefined || channel.kind === kind),
    ),
    [saved.data],
  );

  return (
    <FormSelect
      label={label}
      icon={IconShare}
      name="channelId"
      defaultValue={defaultValue ?? OFFICE}
      options={[OFFICE, ...rows.map((row) => row.id)]}
      names={{
        [OFFICE]: none,
        ...Object.fromEntries(
          rows.map((row) => [
            row.id,
            `${row.name} · ${t('{{percent}}% commission', { percent: row.commissionPercent })}`,
          ]),
        ),
      }}
    />
  );
};
