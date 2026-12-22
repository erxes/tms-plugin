import {
  IconCalendar,
  IconHash,
  IconLanguage,
  IconLetterCase,
  IconMountain,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { oneOf } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { SellingGroup, sellingFieldsOf } from '@/tours/SellingGroup.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { optionalNumber, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { TrackedForm, useBuilder } from './state.tsx';
import type { Translation } from './steps.ts';
import { CONTENT_LANGUAGES, LANGUAGE_NAMES } from '@/tours/languages.ts';

const fieldsOf = (form: FormData) => ({
  name: text(form, 'name'),
  code: text(form, 'code'),
  durationDays: Number(text(form, 'durationDays')),
  difficulty: text(form, 'difficulty'),
  ...sellingFieldsOf(form),
  contentLanguage: oneOf(CONTENT_LANGUAGES, text(form, 'contentLanguage')) ?? undefined,
  minGroupSize: optionalNumber(form, 'minGroupSize') ?? 1,
});

/** Its name, code, length and the language it is written in. */
const TourGroup = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');

  return (
    <FormGroup title={t('The tour')}>
      <FormInput
        label={t('Name')}
        icon={IconLetterCase}
        name="name"
        required
        maxLength={200}
        defaultValue={tour.name}
      />
      <FormInput
        label={t('Code')}
        icon={IconHash}
        name="code"
        required
        maxLength={40}
        defaultValue={tour.code}
      />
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
    </FormGroup>
  );
};

export const TranslatedBasics = ({
  tour,
  translation,
}: {
  tour: Tour;
  translation?: Translation;
}) => {
  const { t } = useTranslation('tms');
  const language = t(LANGUAGE_NAMES[tour.contentLanguage]);

  return (
    <FormGroup title={t('The tour')}>
      <FormInput
        label={t('Name')}
        icon={IconLetterCase}
        name="name"
        maxLength={200}
        defaultValue={translation?.name ?? ''}
        placeholder={tour.name}
        hint={`${language} · ${tour.name}`}
      />
      <FormInput
        label={t('Difficulty')}
        icon={IconMountain}
        name="difficulty"
        maxLength={200}
        defaultValue={translation?.difficulty ?? ''}
        placeholder={tour.difficulty}
        hint={tour.difficulty ? `${language} · ${tour.difficulty}` : undefined}
      />
      <p className="text-xs text-muted-foreground">
        {t(
          'Empty fields use the original text. Code, duration and selling settings are shared across languages.',
        )}
      </p>
    </FormGroup>
  );
};

/** What the tour is: its name, length, how it runs and is priced, and its language. */
export const BasicsStep = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { saved } = useBuilder();

  const update = useMutation(
    orpc.tours.update.mutationOptions(useAfterChange([orpc.tours.key()], saved)),
  );

  return (
    <TrackedForm
      save={(form) => update.mutate({ id: tour.id, ...fieldsOf(form) })}
      error={update.error}
      lockWhileSaving
      pending={update.isPending}
      readOnly={!can('tms.tour.manage')}
      submit={t('Save basics')}
    >
      <TourGroup tour={tour} />
      <SellingGroup tour={tour} />
    </TrackedForm>
  );
};
