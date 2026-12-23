import { Form, LANGUAGES, localTimeZone, StringArrayInput, zoneOffset } from 'erxes-ui';
import { useId } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { SearchPicker } from '~/components/Forms.tsx';
import { CURRENCY_CODES } from '~/lib/format.ts';
import { FormPage } from './FormPage.tsx';
import type { Values } from './values.ts';

const LANGUAGE_CODE = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/iu;

const ZONES = [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])];

const zoneName = (zone: string) => {
  if (zone === 'UTC') return 'UTC';

  const parts = zone.split('/');
  const city = (parts.at(-1) ?? zone).replaceAll('_', ' ');
  const region = parts.length > 1 ? parts[0] : '';
  const offset = zoneOffset(zone);

  return [region ? `${city}, ${region}` : city, offset === 'UTC' ? 'UTC+0' : offset]
    .filter(Boolean)
    .join(' · ');
};

const CURRENCY_NAMES = new Intl.DisplayNames(undefined, { type: 'currency' });

const currencyName = (code: string) => {
  const name = CURRENCY_NAMES.of(code);

  return name && name !== code ? `${code} · ${name}` : code;
};

const TimeZoneField = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();
  const id = useId();
  const here = localTimeZone();

  return (
    <Form.Field
      control={control}
      name="timezone"
      render={({ field }) => (
        <Form.Item>
          <Form.Label htmlFor={id}>{t('Time zone')}</Form.Label>
          <SearchPicker
            id={id}
            name={field.name}
            options={ZONES}
            names={zoneName}
            value={field.value}
            disabled={field.disabled}
            onPick={field.onChange}
          />
          <Form.Description>
            {here && here !== field.value
              ? t(
                  'Days for refunds, cutoffs and guide bookings start at midnight here. Your browser is in {{zone}}.',
                  { zone: zoneName(here) },
                )
              : t('Days for refunds, cutoffs and guide bookings start at midnight here.')}
          </Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

const DefaultCurrencySetting = () => {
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
            options={['', ...CURRENCY_CODES]}
            names={(code) => (code ? currencyName(code) : t('No default'))}
            value={field.value}
            placeholder={t('No default')}
            disabled={field.disabled}
            onPick={field.onChange}
          />
          <Form.Description>
            {field.value
              ? t(
                  'New tours, supplier services and resource rates start in {{code}}. Each can still pick another.',
                  { code: field.value },
                )
              : t(
                  'Without one, each new tour, supplier service and resource rate asks for its currency.',
                )}
          </Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

const LanguageField = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();
  const id = useId();

  return (
    <Form.Field
      control={control}
      name="contentLanguage"
      render={({ field }) => (
        <Form.Item>
          <Form.Label htmlFor={id}>{t('Tour language')}</Form.Label>
          <SearchPicker
            id={id}
            name={field.name}
            options={['mn', 'en']}
            names={(code) => LANGUAGES.find((language) => language.code === code)?.label ?? code}
            value={field.value}
            disabled={field.disabled}
            onPick={(code) => field.onChange(code === 'en' ? 'en' : 'mn')}
          />
          <Form.Description>
            {t(
              'New tours are written in it; the other language is a translation. Each tour can change it.',
            )}
          </Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

const LanguagesField = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();

  return (
    <Form.Field
      control={control}
      name="languages"
      rules={{
        validate: (codes) =>
          codes.every((code) => LANGUAGE_CODE.test(code)) || t('Language codes, such as zh and de'),
      }}
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{t('Translation languages')}</Form.Label>
          <Form.Control>
            <StringArrayInput value={field.value} placeholder="zh" onValueChange={field.onChange} />
          </Form.Control>
          <Form.Description>
            {t(
              'Tours are written in one language. List the others they are translated into for your website, such as zh, de.',
            )}
          </Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

export const GeneralSection = () => {
  const { t } = useTranslation('tms');

  return (
    <FormPage id="general">
      <Form.Section
        title={t('General')}
        description={t('Time zone, currency and languages apply to all channels.')}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TimeZoneField />
          <DefaultCurrencySetting />
          <LanguageField />
          <LanguagesField />
        </div>
      </Form.Section>
    </FormPage>
  );
};
