import { IconSettings } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { CurrencyInput } from '../components/CurrencyInput.tsx';
import { FormInput, SaveForm } from '../components/Forms.tsx';
import { ErrorText, Page, Section } from '../components/Page.tsx';
import type { Outputs } from '../lib/api.ts';
import { int, text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { policyOf, policyText } from '../tours/TourSheet.tsx';

const SettingsForm = ({ settings }: { settings: Outputs['settings']['get'] }) => {
  const { t } = useTranslation('tms');

  const update = useMutation(
    orpc.settings.update.mutationOptions(useAfterChange([orpc.settings.key()])),
  );

  const save = (form: FormData) =>
    update.mutate({
      bookingPrefix: text(form, 'bookingPrefix'),
      holdMinutes: int(form, 'holdMinutes'),
      defaultCurrency: text(form, 'defaultCurrency').toUpperCase() || null,
      defaultCancellationPolicy: policyOf(text(form, 'defaultCancellationPolicy')),
    });

  return (
    <div className="mx-auto w-full max-w-2xl">
      <SaveForm save={save} error={update.error} pending={update.isPending}>
        <div className="grid gap-3 md:grid-cols-2">
          <FormInput
            label={t('Booking number prefix')}
            name="bookingPrefix"
            required
            maxLength={8}
            defaultValue={settings.bookingPrefix}
          />
          <FormInput
            label={t('Minutes a hold keeps seats')}
            name="holdMinutes"
            type="number"
            min={1}
            required
            defaultValue={settings.holdMinutes}
          />
          <CurrencyInput
            label={t('Default currency')}
            name="defaultCurrency"
            defaultValue={settings.defaultCurrency ?? ''}
          />
          <FormInput
            label={t('Default refunds (days:percent)')}
            name="defaultCancellationPolicy"
            placeholder="30:100, 7:50"
            defaultValue={policyText(settings.defaultCancellationPolicy)}
          />
        </div>
      </SaveForm>
    </div>
  );
};

/** Booking numbers, hold length and defaults for new tours. */
export const SettingsPage = () => {
  const { t } = useTranslation('tms');
  const settings = useQuery(orpc.settings.get.queryOptions());

  return (
    <Page icon={IconSettings} crumbs={[{ label: t('Settings') }]}>
      <div className="flex flex-col gap-4 p-4">
        <ErrorText error={settings.error} />
        {settings.data && (
          <Section title={t('Bookings')}>
            <SettingsForm
              key={settings.data.bookingPrefix + settings.data.holdMinutes}
              settings={settings.data}
            />
          </Section>
        )}
      </div>
    </Page>
  );
};
