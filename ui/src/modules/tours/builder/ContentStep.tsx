import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, useConfirm } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useConfirmDiscard } from '~/components/LeaveGuard.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { BasicsStep, TranslatedBasics } from './BasicsStep.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { TrackedForm, useBuilder } from './state.tsx';
import { type Language, LANGUAGE_NAMES, otherLanguage } from '@/tours/languages.ts';
import { useTourWrites } from './writes.ts';
import type { Translation } from './steps.ts';
import { translationOf, WordFields, wordsOf } from './WordFields.tsx';

const OwnWords = ({ tour, editable }: { tour: Tour; editable: boolean }) => {
  const { t } = useTranslation('tms');
  const { saved } = useBuilder();

  const update = useMutation(
    orpc.tours.update.mutationOptions(useAfterChange([orpc.tours.key()], saved)),
  );

  return (
    <TrackedForm
      save={(form) => update.mutate({ id: tour.id, ...wordsOf(form) })}
      error={update.error}
      lockWhileSaving
      pending={update.isPending}
      readOnly={!editable}
      submit={t('Save content')}
    >
      <WordFields values={tour} />
    </TrackedForm>
  );
};

type Section = 'basics' | 'content';

const useTranslationWrites = (tour: Tour, language: Language) => {
  const { t } = useTranslation('tms');
  const { saved } = useBuilder();
  const { confirm } = useConfirm();
  const client = useQueryClient();
  const [round, setRound] = useState(0);
  const keys = [orpc.tourContent.key(), orpc.tours.key()];

  const list = orpc.tourContent.listTranslations.queryOptions({ input: { tourId: tour.id } });

  const save = useMutation(
    orpc.tourContent.saveTranslation.mutationOptions(
      useAfterChange(keys, (row: Translation) => {
        client.setQueryData(list.queryKey, (rows) => [
          ...(rows ?? []).filter((item) => item.language !== language),
          row,
        ]);
        saved();
      }),
    ),
  );

  const remove = useMutation(
    orpc.tourContent.removeTranslation.mutationOptions(
      useAfterChange(keys, () => {
        client.setQueryData(list.queryKey, (rows) =>
          rows?.filter((row) => row.language !== language),
        );
        setRound((old) => old + 1);
        saved();
      }),
    ),
  );

  const drop = async () => {
    const accepted = await confirm({
      message: t('Remove the {{language}} translation?', { language: t(LANGUAGE_NAMES[language]) }),
      options: { okLabel: t('Remove'), variants: { ok: 'destructive' } },
    }).then(
      () => true,
      () => false,
    );

    if (accepted) remove.mutate({ tourId: tour.id, language });
  };

  return { save, remove, drop, round };
};

const TranslatedWords = ({
  section,
  tour,
  language,
  translation,
  editable,
}: {
  tour: Tour;
  section: Section;
  language: Language;
  translation?: Translation;
  editable: boolean;
}) => {
  const { t } = useTranslation('tms');
  const { save, remove, drop, round } = useTranslationWrites(tour, language);

  return (
    <TrackedForm
      key={round}
      save={(form) => save.mutate({ tourId: tour.id, language, ...translationOf(form, section) })}
      error={save.error ?? remove.error}
      lockWhileSaving
      pending={save.isPending || remove.isPending}
      readOnly={!editable}
      submit={t('Save {{language}} translation', { language: t(LANGUAGE_NAMES[language]) })}
    >
      {section === 'basics' ? (
        <TranslatedBasics tour={tour} translation={translation} />
      ) : (
        <WordFields
          values={translation ?? {}}
          own={tour}
          ownName={t(LANGUAGE_NAMES[tour.contentLanguage])}
        />
      )}
      {section === 'content' && translation && editable && (
        <div className="px-2">
          <Button type="button" variant="ghost" onClick={() => void drop()}>
            {t('Remove translation')}
          </Button>
        </div>
      )}
    </TrackedForm>
  );
};

const missingCount = (section: Section, tour: Tour, translation?: Translation) => {
  if (section === 'basics') {
    return (
      Number(!translation?.name) + Number(Boolean(tour.difficulty && !translation?.difficulty))
    );
  }

  return translation?.missing.filter((field) => field !== 'difficulty').length;
};

interface ContentProps {
  tour: Tour;
  section: Section;
  translations: Translation[];
}

const useContentLanguage = (tour: Tour, translations: Translation[]) => {
  // The host can remount the builder when switching between mobile and desktop.
  const [picked, setLanguage] = useQueryState('translation');
  const other = otherLanguage(tour.contentLanguage);
  const language = picked === other ? other : tour.contentLanguage;
  const translation = translations.find((row) => row.language === other);

  return { language, other, translation, setLanguage };
};

export const LanguagePicker = ({ section, tour, translations }: ContentProps) => {
  const { t } = useTranslation('tms');
  const { language, other, translation, setLanguage } = useContentLanguage(tour, translations);
  const missing = missingCount(section, tour, translation);
  const { dirty, discard } = useBuilder();
  const confirmDiscard = useConfirmDiscard();
  const writes = useTourWrites();

  const pick = async (next: Language) => {
    if (next === language || writes) return;

    if (dirty) {
      if (!(await confirmDiscard())) return;

      discard();
    }

    await setLanguage(next === tour.contentLanguage ? null : next);
  };

  return (
    <fieldset className="flex w-fit min-w-0 max-w-full flex-wrap items-center gap-1 rounded-lg bg-muted p-1">
      <legend className="sr-only">{t('Content language')}</legend>
      {[tour.contentLanguage, other].map((each) => (
        <Button
          key={each}
          variant={each === language ? 'outline' : 'ghost'}
          aria-pressed={each === language}
          onClick={() => void pick(each)}
        >
          {t(LANGUAGE_NAMES[each])}
          {each === tour.contentLanguage ? (
            <Badge variant="muted">{t('Base')}</Badge>
          ) : (
            <Badge variant={translation && !missing ? 'success' : 'warning'}>
              {!translation
                ? t('Not translated')
                : missing
                  ? t('Not translated: {{fields}}', { fields: missing })
                  : t('Translated')}
            </Badge>
          )}
        </Button>
      ))}
    </fieldset>
  );
};

export const ContentStep = ({ section, tour, translations }: ContentProps) => {
  const { can } = useAccess();
  const { language, translation } = useContentLanguage(tour, translations);
  const editable = can('tms.tour.manage');

  return language === tour.contentLanguage ? (
    section === 'basics' ? (
      <BasicsStep tour={tour} />
    ) : (
      <OwnWords tour={tour} editable={editable} />
    )
  ) : (
    <TranslatedWords
      section={section}
      key={language}
      tour={tour}
      language={language}
      translation={translation}
      editable={editable}
    />
  );
};
