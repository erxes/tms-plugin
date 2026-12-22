import { IconLetterCase, IconMountain } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { SellingGroup } from '@/tours/SellingGroup.tsx';
import { TourGroup, basicsOf } from '@/tours/TourBasics.tsx';
import { FormGroup, FormInput } from '~/components/Forms.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { TrackedForm, useBuilder } from './state.tsx';
import type { Translation } from './steps.ts';
import { LANGUAGE_NAMES } from '@/tours/languages.ts';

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
      save={(form) => update.mutate({ id: tour.id, ...basicsOf(form) })}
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
