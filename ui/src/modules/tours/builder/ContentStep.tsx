import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { BasicsStep, TranslatedBasics } from './BasicsStep.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { TrackedForm, useBuilder } from './state.tsx';
import { type Language, LANGUAGE_NAMES } from '@/tours/languages.ts';
import { useContentLanguage } from './StepLanguage.tsx';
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
  section: 'basics' | 'content';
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
        <WordFields values={translation ?? {}} translating={{ language, own: tour }} />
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

export const ContentStep = ({
  section,
  tour,
  translations,
}: {
  section: 'basics' | 'content';
  tour: Tour;
  translations: Translation[];
}) => {
  const { can } = useAccess();
  const { language } = useContentLanguage(tour);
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
      translation={translations.find((row) => row.language === language)}
      editable={editable}
    />
  );
};
