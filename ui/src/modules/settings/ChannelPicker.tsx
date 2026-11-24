import { Label, Select } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Channel } from '~/lib/api.ts';

/** The value of the `all` choice. */
export const ALL_CHANNELS = 'all';

/**
 * Picks the sales channel a settings page is for (`?channel=<id>`). With `all`, its first choice
 * is every channel at once, named `all`.
 */
export const ChannelPicker = ({
  channels,
  value,
  onChange,
  all,
}: {
  channels: Pick<Channel, 'id' | 'name'>[];
  value: string;
  onChange: (id: string) => void;
  all?: string;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();

  const nameOf = (current: unknown) =>
    current === ALL_CHANNELS && all
      ? all
      : (channels.find((channel) => channel.id === current)?.name ?? '');

  return (
    <div className="flex flex-col gap-1.5 sm:max-w-sm">
      <Label htmlFor={id}>{t('Channel')}</Label>
      <Select
        value={value}
        onValueChange={(next) => {
          if (typeof next === 'string') onChange(next);
        }}
      >
        <Select.Trigger id={id}>
          <Select.Value>{nameOf}</Select.Value>
        </Select.Trigger>
        <Select.Content align="start">
          {all && <Select.Item value={ALL_CHANNELS}>{all}</Select.Item>}
          {channels.map((channel) => (
            <Select.Item key={channel.id} value={channel.id}>
              {channel.name}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
    </div>
  );
};
