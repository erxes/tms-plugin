import { IconLuggage, IconLuggageOff } from '@tabler/icons-react';
import { Button, Checkbox, Popover, Switch } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { META } from './noticeTexts.ts';
import type { NoticeRule } from './values.ts';

type Channel = NoticeRule['travellerChannels'][number];

const CHANNELS: { channel: Channel; label: string }[] = [
  { channel: 'email', label: 'Email' },
  { channel: 'sms', label: 'SMS' },
];

const Channels = ({
  rule,
  onChange,
}: {
  rule: NoticeRule;
  onChange: (next: NoticeRule) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex flex-col gap-2 pl-12">
      <p className="text-xs text-muted-foreground">{t('Always in their inbox. Also by:')}</p>
      {CHANNELS.map(({ channel, label }) => (
        <label key={channel} className="flex items-center gap-2 text-sm">
          <Checkbox
            disabled={!rule.travellerOn}
            checked={rule.travellerChannels.includes(channel)}
            onCheckedChange={(checked) =>
              onChange({
                ...rule,
                travellerChannels: CHANNELS.map((row) => row.channel).filter((row) =>
                  row === channel ? checked : rule.travellerChannels.includes(row),
                ),
              })
            }
          />
          {t(label)}
        </label>
      ))}
    </div>
  );
};

export const TravellerPicker = ({
  rule,
  disabled,
  onChange,
}: {
  rule: NoticeRule;
  disabled: boolean;
  onChange: (next: NoticeRule) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const meta = META[rule.notice];

  if (!meta.traveller) return null;

  const ways = [
    t('Inbox'),
    ...CHANNELS.filter(({ channel }) => rule.travellerChannels.includes(channel)).map(({ label }) =>
      t(label),
    ),
  ];

  const summary = rule.travellerOn
    ? t('Traveller: {{ways}}', { ways: ways.join(', ') })
    : t('Traveller not told');

  return (
    <Popover>
      <Popover.Trigger
        disabled={disabled}
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            title={summary}
            className="max-w-full justify-start sm:w-44"
          />
        }
      >
        {rule.travellerOn ? <IconLuggage /> : <IconLuggageOff />}
        <span className="sr-only">
          {t('What the traveller gets for {{notice}}:', { notice: t(meta.label).toLowerCase() })}
        </span>
        <span className="truncate">{summary}</span>
      </Popover.Trigger>
      <Popover.Content align="end" className="w-72">
        <div className="flex flex-col gap-3">
          <div className="flex items-start gap-3">
            <Switch
              id={id}
              checked={rule.travellerOn}
              onCheckedChange={(travellerOn) => onChange({ ...rule, travellerOn })}
              className="mt-0.5"
            />
            <div className="flex flex-col">
              <label htmlFor={id} className="text-sm font-medium">
                {t('Tell the traveller')}
              </label>
              <span className="text-xs text-muted-foreground">{t(meta.traveller)}</span>
            </div>
          </div>
          <Channels rule={rule} onChange={onChange} />
        </div>
      </Popover.Content>
    </Popover>
  );
};
