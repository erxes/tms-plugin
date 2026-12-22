import { IconLanguage, IconPlus, IconRoute, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, oneOf, useConfirm } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSelect } from '~/components/Forms.tsx';
import { LeaveGuard, useConfirmDiscard } from '~/components/LeaveGuard.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { rowsOf } from '~/lib/paging.ts';
import { orpc } from '~/orpc.ts';
import { useTourWrites } from '@/tours/builder/writes.ts';
import { galleryOf, itineraryOf, useDayPlan } from '@/tours/dayPlan.ts';
import { ImageForm } from '@/tours/ImageField.tsx';
import { DayList, VersionFields } from '@/tours/ItineraryDayList.tsx';
import { CONTENT_LANGUAGES, LANGUAGE_NAMES, type Language } from '@/tours/languages.ts';
import { fileUrl } from '@/tours/pictures/upload.tsx';
import { useTemplateDetails, useTemplates } from '@/tours/TemplateChoice.tsx';
import { useChannelDirty } from './SettingsLayout.tsx';

type Template = Outputs['itineraryTemplates']['get'];

type Summary = Outputs['itineraryTemplates']['list']['items'][number];

const TemplateFields = ({
  name,
  contentLanguage,
  setLanguage,
}: {
  name?: string;
  contentLanguage: Language;
  setLanguage: (language: Language) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <div className="grid gap-3 border-b pb-4 @3xl:grid-cols-2">
      <FormInput
        label={t('Template name')}
        name="name"
        icon={IconRoute}
        defaultValue={name}
        maxLength={200}
        required
      />
      <FormSelect
        label={t('Content language')}
        icon={IconLanguage}
        name="contentLanguage"
        required
        options={CONTENT_LANGUAGES}
        names={{ mn: t(LANGUAGE_NAMES.mn), en: t(LANGUAGE_NAMES.en) }}
        defaultValue={contentLanguage}
        onChange={(value) => setLanguage(oneOf(CONTENT_LANGUAGES, value) ?? contentLanguage)}
      />
    </div>
  );
};

const editablePlan = (initial?: Template) => ({
  days:
    initial?.days.map((day, position) => ({
      ...day,
      id: crypto.randomUUID(),
      position,
    })) ?? [],
  pictures:
    initial?.pictures.map((p) => ({ ...p, id: crypto.randomUUID(), url: fileUrl(p.fileId) })) ?? [],
});

const TemplateForm = ({
  initial,
  channel,
  language,
  close,
}: {
  initial?: Template;
  channel: string | null;
  language: Language;
  close: () => void;
}) => {
  const { t } = useTranslation('tms');
  const [contentLanguage, setLanguage] = useState(initial?.contentLanguage ?? language);
  const [dirty, setDirty] = useState(false);
  const confirmDiscard = useConfirmDiscard();
  const edited = () => setDirty(true);
  useChannelDirty(dirty);

  const [base] = useState(() => editablePlan(initial));
  const plan = useDayPlan(base, initial?.durationDays ?? 1, edited);

  const save = useMutation(
    orpc.itineraryTemplates.save.mutationOptions(
      useAfterChange([orpc.itineraryTemplates.key()], close),
    ),
  );

  const durationDays = plan.days.length;

  const cancel = async () => {
    if (!dirty || (await confirmDiscard())) close();
  };

  return (
    <div className="@container" onChange={edited} onInput={edited}>
      <LeaveGuard dirty={dirty} />
      <ImageForm
        inline
        pending={save.isPending}
        disableSave={useTourWrites()}
        error={save.error}
        submit={t('Save template')}
        onCancel={() => void cancel()}
        save={(form) =>
          save.mutate({
            id: initial?.id,
            channelId: initial ? initial.channelId : channel,
            name: text(form, 'name'),
            contentLanguage,
            durationDays,
            notes: text(form, 'notes'),
            coverImageId: text(form, 'coverImageId') || null,
            days: itineraryOf(form, plan),
            pictures: galleryOf(plan),
          })
        }
      >
        <TemplateFields
          name={initial?.name}
          contentLanguage={contentLanguage}
          setLanguage={setLanguage}
        />
        <DayList
          tour={{ contentLanguage, durationDays }}
          plan={plan}
          editable
          settings={
            <VersionFields
              version={initial ?? { notes: '', coverImageId: null }}
              editable
              onEdit={edited}
            />
          }
        />
      </ImageForm>
    </div>
  );
};

const useRemoveTemplate = () => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();

  const remove = useMutation(
    orpc.itineraryTemplates.remove.mutationOptions(useAfterChange([orpc.itineraryTemplates.key()])),
  );

  const ask = async (row: Summary) => {
    const accepted = await confirm({
      message: t('Delete {{name}}?', { name: row.name }),
      options: {
        description: t('Existing tours keep their itineraries.'),
        okLabel: t('Delete'),
        variants: { ok: 'destructive' },
      },
    }).then(
      () => true,
      () => false,
    );

    if (accepted) remove.mutate({ id: row.id });
  };

  return { remove, ask };
};

const LibraryList = ({ channel, open }: { channel: string | null; open: (id: string) => void }) => {
  const { t } = useTranslation('tms');
  const { readOnly } = useAccess();
  const query = useTemplates(channel);
  const rows = rowsOf(query.data);
  const details = useTemplateDetails();
  const { remove, ask } = useRemoveTemplate();

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">{t('Itinerary templates')}</h2>
          <p className="text-sm text-muted-foreground">
            {t('Choose a template when creating a tour. Each tour gets its own copy.')}
          </p>
        </div>
        {!readOnly && (
          <Button onClick={() => open('new')}>
            <IconPlus aria-hidden />
            {t('New template')}
          </Button>
        )}
      </div>
      <ErrorText error={query.error ?? remove.error} />
      {query.isPending && <p>{t('Loading…')}</p>}
      {query.isSuccess && !rows.length && (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          {t('No itinerary templates yet')}
        </p>
      )}
      {!!rows.length && (
        <ul className="divide-y rounded-lg border">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center gap-3 p-3">
              <IconRoute aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate font-medium">{row.name}</p>
                <p className="text-xs text-muted-foreground">
                  {details(row)}
                  {!row.channelId && ` · ${t('All channels')}`}
                </p>
              </div>
              {!readOnly && (
                <>
                  <Button variant="outline" size="sm" onClick={() => open(row.id)}>
                    {t('Edit')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('Delete')}
                    disabled={remove.isPending}
                    onClick={() => void ask(row)}
                  >
                    <IconTrash aria-hidden />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {query.hasNextPage && (
        <Button
          variant="outline"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t('Load more')}
        </Button>
      )}
    </>
  );
};

export const ItineraryLibrary = ({ channel }: { channel: string | null }) => {
  const { t } = useTranslation('tms');
  const [id, setId] = useState('');
  const settings = useQuery(orpc.settings.get.queryOptions());

  const current = useQuery({
    ...orpc.itineraryTemplates.get.queryOptions({ input: { id } }),
    enabled: !!id && id !== 'new',
  });

  const close = () => setId('');

  if (!id) return <LibraryList channel={channel} open={setId} />;

  if (id === 'new' && settings.isPending) return <p>{t('Loading…')}</p>;

  if (id !== 'new' && !current.data) {
    if (current.error)
      return (
        <>
          <ErrorText error={current.error} />
          <Button variant="outline" onClick={close}>
            {t('Cancel')}
          </Button>
        </>
      );

    return <p>{t('Loading…')}</p>;
  }

  return (
    <TemplateForm
      initial={current.data}
      channel={channel}
      language={settings.data?.contentLanguage ?? 'mn'}
      close={close}
    />
  );
};
