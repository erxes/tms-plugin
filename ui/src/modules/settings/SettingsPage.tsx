import { IconSettings } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Form, Input, localTimeZone, Select, toast, zoneOffset } from 'erxes-ui';
import { useId } from 'react';
import { type RegisterOptions, useForm, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { SearchPicker } from '~/components/Forms.tsx';
import { ErrorText, Page } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { CURRENCY_CODES } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { policyOf, policyText, TIERS } from '@/tours/TourForm.tsx';

type Settings = Outputs['settings']['get'];

interface Values {
  bookingPrefix: string;
  holdMinutes: string;
  defaultCurrency: string;
  timezone: string;
  defaultCancellationPolicy: string;
}

const valuesOf = (settings: Settings): Values => ({
  bookingPrefix: settings.bookingPrefix,
  holdMinutes: String(settings.holdMinutes),
  defaultCurrency: settings.defaultCurrency ?? '',
  timezone: settings.timezone,
  defaultCancellationPolicy: policyText(settings.defaultCancellationPolicy),
});

const SettingInput = ({
  name,
  label,
  hint,
  placeholder,
  type = 'text',
  rules,
}: {
  name: keyof Values;
  label: string;
  hint?: string;
  placeholder?: string;
  type?: 'text' | 'number';
  rules?: RegisterOptions<Values, keyof Values>;
}) => {
  const { control } = useFormContext<Values>();

  return (
    <Form.Field
      control={control}
      name={name}
      rules={rules}
      render={({ field }) => (
        <Form.Item>
          <Form.Label required={Boolean(rules?.required)}>{label}</Form.Label>
          <Form.Control>
            <Input {...field} type={type} placeholder={placeholder} />
          </Form.Control>
          {hint && <Form.Description>{hint}</Form.Description>}
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

const COMMON_ZONES = [
  'Asia/Ulaanbaatar',
  'Asia/Hovd',
  'Asia/Shanghai',
  'Asia/Seoul',
  'Asia/Tokyo',
  'Asia/Singapore',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Los_Angeles',
  'UTC',
];

const zoneChoices = (current: string) => [
  ...new Set(
    [localTimeZone(), current, ...COMMON_ZONES].filter((zone): zone is string => Boolean(zone)),
  ),
];

const zoneLabel = (zone: string) => {
  if (zone === 'UTC') return 'UTC';

  const offset = zoneOffset(zone);
  const city = (zone.split('/').pop() ?? zone).replaceAll('_', ' ');

  return offset ? `${city}, ${offset === 'UTC' ? 'UTC+0' : offset}` : city;
};

const ZoneSelect = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();

  return (
    <Form.Field
      control={control}
      name="timezone"
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{t('Time zone')}</Form.Label>
          <Select value={field.value} onValueChange={field.onChange}>
            <Form.Control>
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
            </Form.Control>
            <Select.Content>
              {zoneChoices(field.value).map((zone) => (
                <Select.Item key={zone} value={zone}>
                  {zoneLabel(zone)}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
          <Form.Description>
            {t('Refunds, cutoffs and assignments count days in it.')}
          </Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

const CurrencySetting = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();
  const id = useId();

  return (
    <Form.Field
      control={control}
      name="defaultCurrency"
      render={({ field }) => (
        <Form.Item>
          <Form.Label htmlFor={id}>{t('Default currency')}</Form.Label>
          <SearchPicker
            id={id}
            name={field.name}
            options={CURRENCY_CODES}
            names={(code) => code}
            value={field.value}
            onPick={field.onChange}
          />
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

const BookingsSection = () => {
  const { t } = useTranslation('tms');

  return (
    <Form.Section
      title={t('Bookings')}
      description={t('How new bookings are numbered and how long a hold keeps seats.')}
    >
      <div className="flex max-w-md flex-col gap-4">
        <SettingInput
          name="bookingPrefix"
          label={t('Booking prefix')}
          placeholder="TMS"
          rules={{
            required: t('Enter a prefix'),
            pattern: {
              value: /^[A-Z0-9]{1,10}$/,
              message: t('Up to 10 capital letters or digits'),
            },
          }}
        />
        <SettingInput
          name="holdMinutes"
          type="number"
          label={t('Hold minutes')}
          hint={t('How long a hold keeps seats.')}
          rules={{
            required: t('Enter the minutes'),
            validate: (value) => {
              const minutes = Number(value);

              return (
                (Number.isInteger(minutes) && minutes >= 1 && minutes <= 60 * 24 * 14) ||
                t('Use a whole number from 1 to 20160')
              );
            },
          }}
        />
        <ZoneSelect />
      </div>
    </Form.Section>
  );
};

const ToursSection = () => {
  const { t } = useTranslation('tms');

  return (
    <Form.Section title={t('New tours')} description={t('What a new tour starts with.')}>
      <div className="flex max-w-md flex-col gap-4">
        <CurrencySetting />
        <SettingInput
          name="defaultCancellationPolicy"
          label={t('Default refunds')}
          placeholder="30:100, 7:50"
          hint={t('Days before departure : percent refunded')}
          rules={{
            validate: (value) =>
              !value.trim() ||
              TIERS.test(value.trim()) ||
              t('Write days before:percent, such as 30:100, 7:50'),
          }}
        />
      </div>
    </Form.Section>
  );
};

const SettingsForm = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation('tms');
  const form = useForm<Values>({ defaultValues: valuesOf(settings) });

  const update = useMutation(
    orpc.settings.update.mutationOptions(
      useAfterChange([orpc.settings.key()], (saved: Settings) => {
        form.reset(valuesOf(saved));
        toast({ title: t('Settings saved') });
      }),
    ),
  );

  const submit = form.handleSubmit((values) =>
    update.mutate({
      bookingPrefix: values.bookingPrefix.trim(),
      holdMinutes: Number(values.holdMinutes),
      defaultCurrency: values.defaultCurrency || null,
      timezone: values.timezone,
      defaultCancellationPolicy: policyOf(values.defaultCancellationPolicy),
    }),
  );

  return (
    <Form {...form}>
      <form className="flex flex-col gap-4" noValidate onSubmit={(event) => void submit(event)}>
        <BookingsSection />
        <ToursSection />
        <Form.SaveBar saving={update.isPending} saveLabel={t('Save settings')} />
      </form>
    </Form>
  );
};

export const SettingsPage = () => {
  const { t } = useTranslation('tms');
  const settings = useQuery(orpc.settings.get.queryOptions());

  return (
    <Page icon={IconSettings} crumbs={[{ label: t('Settings') }]}>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">
        <ErrorText error={settings.error} />
        {settings.data && <SettingsForm settings={settings.data} />}
      </div>
    </Page>
  );
};
