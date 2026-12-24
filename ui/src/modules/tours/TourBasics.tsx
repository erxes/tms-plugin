import {
  IconCalendar,
  IconHash,
  IconLanguage,
  IconLetterCase,
  IconMountain,
} from '@tabler/icons-react';
import { oneOf } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import type { Tour } from '~/lib/api.ts';
import { optionalNumber, text } from '~/lib/form.ts';
import { sellingFieldsOf } from './SellingGroup.tsx';
import { CONTENT_LANGUAGES, LANGUAGE_NAMES } from './languages.ts';
import { TemplateChoice } from './TemplateChoice.tsx';

export const basicsOf = (form: FormData) => ({
  name: text(form, 'name'),
  code: text(form, 'code'),
  durationDays: Number(text(form, 'durationDays')),
  difficulty: text(form, 'difficulty'),
  ...sellingFieldsOf(form),
  contentLanguage: oneOf(CONTENT_LANGUAGES, text(form, 'contentLanguage')) ?? undefined,
  minGroupSize: optionalNumber(form, 'minGroupSize') ?? 1,
});

/** Its name, code, length and the language it is written in. */
export const TourGroup = ({ tour }: { tour?: Tour }) => {
  const { t } = useTranslation('tms');

  return (
    <FormGroup title={tour ? t('The tour') : t('Basic information')}>
      <FormInput
        label={t('Name')}
        icon={IconLetterCase}
        name="name"
        wide
        required
        maxLength={200}
        pattern=".*\S.*"
        placeholder={t('e.g. Terelj weekend')}
        defaultValue={tour?.name}
      />
      <FormInput
        label={t('Code')}
        icon={IconHash}
        name="code"
        hint={tour && t('Starts the codes of its departures.')}
        required={!!tour}
        maxLength={40}
        placeholder={tour ? undefined : t('Auto-generated from name and days')}
        defaultValue={tour?.code}
      />
      {tour ? (
        <>
          <FormInput
            label={t('Days')}
            icon={IconCalendar}
            name="durationDays"
            type="number"
            min={1}
            max={365}
            required
            defaultValue={tour.durationDays}
          />
          <FormInput
            label={t('Difficulty')}
            icon={IconMountain}
            name="difficulty"
            maxLength={200}
            placeholder={t('e.g. Easy')}
            defaultValue={tour.difficulty}
          />
          <FormSelect
            label={t('Content language')}
            icon={IconLanguage}
            name="contentLanguage"
            options={CONTENT_LANGUAGES}
            names={{ mn: t(LANGUAGE_NAMES.mn), en: t(LANGUAGE_NAMES.en) }}
            defaultValue={tour.contentLanguage}
            required
            hint={t('The language the tour is written in. The other is a translation.')}
          />
        </>
      ) : (
        <TemplateChoice />
      )}
    </FormGroup>
  );
};
