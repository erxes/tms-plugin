import { Label, Select } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Channel } from '~/lib/api.ts';

export const ChannelPicker = ({
  channels,
  value,
  onChange,
}: {
  channels: Pick<Channel, 'id' | 'name'>[];
  value?: string;
  onChange: (id: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();

  const nameOf = (current: unknown) =>
    channels.find((channel) => channel.id === current)?.name ?? t('Choose a sales channel');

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
