import {
  IconActivity,
  IconBed,
  IconBus,
  IconMapPin,
  IconToolsKitchen2,
  IconNotes,
  IconTag,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { FormInput, FormTextarea } from '~/components/Forms.tsx';
import { GuidanceFields } from './DailyGuidance.tsx';
import type { Entry } from './entries.ts';
import { type Language, LANGUAGE_NAMES } from './languages.ts';

/**
 * The entry's words in the tour's other language, each showing the own words it translates. Closed
 * until the entry has some; a field left empty shows the tour's own words to readers.
 */
export const TranslatedFields = ({
  entry: { key, day },
  language,
}: {
  entry: Entry;
  language: Language;
}) => {
  const { t } = useTranslation('tms');
  const name = (field: string) => `${language}-${field}-${key}`;
  const words = day?.translations?.[language];
  const named = { language: t(LANGUAGE_NAMES[language]) };

  return (
    <details className="rounded-md border border-dashed p-3" open={Boolean(words)}>
      <summary className="cursor-pointer text-xs font-medium">
        {t('{{language}} translation', named)}
      </summary>
      <fieldset className="mt-3 flex flex-col gap-3">
        <legend className="sr-only">{t('{{language}} translation', named)}</legend>
        <p className="text-xs text-muted-foreground">
          {t('A field left empty shows the tour’s own words.')}
        </p>
        <FormInput
          icon={IconTag}
          label={t('Title')}
          name={name('title')}
          defaultValue={words?.title}
          placeholder={day?.title}
        />
        <FormTextarea
          icon={IconNotes}
          label={t('Description')}
          name={name('description')}
          rows={2}
          defaultValue={words?.description}
          placeholder={day?.description}
        />
        <FormInput
          icon={IconMapPin}
          label={t('Location')}
          name={name('location')}
          defaultValue={words?.location}
          placeholder={day?.location}
        />
        <FormInput
          icon={IconActivity}
          label={t('Activities')}
          hint={t('Separate with commas.')}
          name={name('activities')}
          defaultValue={words?.activities?.join(', ')}
          placeholder={day?.activities.join(', ')}
        />
        <FormInput
          icon={IconBed}
          label={t('Stay')}
          name={name('accommodation')}
          defaultValue={words?.accommodation}
          placeholder={day?.accommodation}
        />
        <FormInput
          icon={IconBus}
          label={t('Transport')}
          name={name('transport')}
          defaultValue={words?.transport}
          placeholder={day?.transport}
        />
        <FormInput
          icon={IconToolsKitchen2}
          label={t('Meals')}
          name={name('meals')}
          defaultValue={words?.meals?.join(', ')}
          placeholder={day?.meals.join(', ')}
        />
        <GuidanceFields name={name} values={words} original={day} />
      </fieldset>
    </details>
  );
};
