import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, useConfirm } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useConfirmDiscard } from '~/components/LeaveGuard.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { Tracked, useBuilder } from './state.tsx';
import { type Language, LANGUAGE_NAMES, otherLanguage } from '@/tours/languages.ts';
import { useTourWrites } from './writes.ts';
import type { Translation } from './steps.ts';
import { WordFields, wordsOf } from './WordFields.tsx';

const OwnWords = ({ tour, editable }: { tour: Tour; editable: boolean }) => {
  const { t } = useTranslation('tms');
  const { saved, discard } = useBuilder();
  // Cancel starts the form over from what is saved, its lists included.
  const [round, setRound] = useState(0);

  const update = useMutation(
    orpc.tours.update.mutationOptions(useAfterChange([orpc.tours.key()], saved)),
  );

  return (
    <Tracked>
      <SaveForm
        key={round}
        save={(form) => update.mutate({ id: tour.id, ...wordsOf(form) })}
        onCancel={() => {
          setRound(round + 1);
          discard();
        }}
        error={update.error}
        lockWhileSaving
        pending={update.isPending}
        readOnly={!editable}
        submit={t('Save content')}
      >
        <WordFields values={tour} />
      </SaveForm>
    </Tracked>
  );
};

const TranslatedWords = ({
  tour,
  language,
  translation,
  editable,
}: {
  tour: Tour;
  language: Language;
  translation?: Translation;
  editable: boolean;
}) => {
  const { t } = useTranslation('tms');
  const { saved, discard } = useBuilder();
  const { confirm } = useConfirm();
  const client = useQueryClient();
  const [round, setRound] = useState(0);
  const keys = [orpc.tourContent.key(), orpc.tours.key()];

  const save = useMutation(
    orpc.tourContent.saveTranslation.mutationOptions(useAfterChange(keys, saved)),
  );

  const remove = useMutation(
    orpc.tourContent.removeTranslation.mutationOptions(
      useAfterChange(keys, () => {
        const list = orpc.tourContent.listTranslations.queryOptions({ input: { tourId: tour.id } });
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

  return (
    <Tracked>
      <SaveForm
        key={round}
        save={(form) =>
          save.mutate({ tourId: tour.id, language, name: text(form, 'name'), ...wordsOf(form) })
        }
        onCancel={() => {
          setRound((old) => old + 1);
          discard();
        }}
        error={save.error ?? remove.error}
        lockWhileSaving
        pending={save.isPending || remove.isPending}
        readOnly={!editable}
        submit={t('Save {{language}} translation', { language: t(LANGUAGE_NAMES[language]) })}
      >
        <WordFields
          values={translation ?? {}}
          own={tour}
          ownName={t(LANGUAGE_NAMES[tour.contentLanguage])}
        />
        {translation && editable && (
          <div className="px-2">
            <Button type="button" variant="ghost" onClick={() => void drop()}>
              {t('Remove translation')}
            </Button>
          </div>
        )}
      </SaveForm>
    </Tracked>
  );
};

/** The tour's words in its own language, and its translation, edited one language at a time. */
export const ContentStep = ({
  tour,
  translations,
}: {
  tour: Tour;
  translations: Translation[];
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { dirty, discard } = useBuilder();
  const confirmDiscard = useConfirmDiscard();
  // The tour's own language until the member picks the other.
  const [picked, setLanguage] = useState<Language | null>(null);
  const language = picked ?? tour.contentLanguage;
  const other = otherLanguage(tour.contentLanguage);
  const translation = translations.find((row) => row.language === other);
  const editable = can('tms.tour.manage');

  const writes = useTourWrites();

  const pick = async (next: Language) => {
    if (next === language || writes) return;

    if (dirty) {
      if (!(await confirmDiscard())) return;

      discard();
    }

    setLanguage(next);
  };

  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex w-fit flex-wrap items-center gap-1 rounded-lg bg-muted p-1">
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
              <Badge variant={translation && !translation.missing.length ? 'success' : 'warning'}>
                {!translation
                  ? t('Not translated')
                  : translation.missing.length
                    ? t('Not translated: {{fields}}', { fields: translation.missing.length })
                    : t('Translated')}
              </Badge>
            )}
          </Button>
        ))}
      </fieldset>
      {language === tour.contentLanguage ? (
        <OwnWords key="own" tour={tour} editable={editable} />
      ) : (
        <TranslatedWords
          key={language}
          tour={tour}
          language={language}
          translation={translation}
          editable={editable}
        />
      )}
    </div>
  );
};
