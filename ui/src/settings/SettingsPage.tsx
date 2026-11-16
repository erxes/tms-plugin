import { IconSettings } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Form, Input, toast } from 'erxes-ui';
import { type RegisterOptions, useForm, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ErrorText, Page } from '../components/Page.tsx';
import type { Outputs } from '../lib/api.ts';
import { isCurrency } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { policyOf, policyText, TIERS } from '../tours/TourForm.tsx';

type Settings = Outputs['settings']['get'];

interface Values {
  bookingPrefix: string;
  holdMinutes: string;
  defaultCurrency: string;
  defaultCancellationPolicy: string;
}

const valuesOf = (settings: Settings): Values => ({
  bookingPrefix: settings.bookingPrefix,
  holdMinutes: String(settings.holdMinutes),
  defaultCurrency: settings.defaultCurrency ?? '',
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

const BookingsSection = () => {
  const { t } = useTranslation('tms');

  return (
    <Form.Section
      title={t('Bookings')}
      description={t('How new bookings are numbered and how long a hold keeps seats.')}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SettingInput
          name="bookingPrefix"
          label={t('Booking number prefix')}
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
          label={t('Minutes a hold keeps seats')}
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
      </div>
    </Form.Section>
  );
};

const ToursSection = () => {
  const { t } = useTranslation('tms');

  return (
    <Form.Section title={t('New tours')} description={t('What a new tour starts with.')}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SettingInput
          name="defaultCurrency"
          label={t('Default currency')}
          placeholder="MNT"
          rules={{
            validate: (value) =>
              !value.trim() ||
              isCurrency(value.trim().toUpperCase()) ||
              t('Use an ISO 4217 code such as MNT or USD'),
          }}
        />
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
      defaultCurrency: values.defaultCurrency.trim().toUpperCase() || null,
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
