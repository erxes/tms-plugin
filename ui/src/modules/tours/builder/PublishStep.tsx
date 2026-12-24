import { memberQueries } from '@erxes/core-contract/client';
import { IconHistory } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, MemberLink, useConfirm } from 'erxes-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { MoreFields, OptionalSection } from '~/components/OptionalSection.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { dateTime } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { type Language, LANGUAGE_NAMES, otherLanguage } from '@/tours/languages.ts';
import { PublishChecklist, useTourStatus } from '@/tours/PublishChecklist.tsx';
import { useBuilder } from './state.tsx';
import { useTourWrites } from './writes.ts';
import { TourPreview } from './TourPreview.tsx';
import { WebsiteReadiness } from './WebsiteReadiness.tsx';
import { CHANGE_NAMES, type Facts } from './steps.ts';

/** Two or more choices shown as pressed buttons, with a name for screen readers. */
const Choice = <T extends string | number>({
  legend,
  options,
  value,
  onPick,
}: {
  legend: string;
  options: { value: T; label: string }[];
  value: T;
  onPick: (value: T) => void;
}) => (
  <fieldset className="flex flex-wrap gap-2">
    <legend className="sr-only">{legend}</legend>
    {options.map((option) => (
      <Button
        key={option.value}
        variant={option.value === value ? 'secondary' : 'ghost'}
        aria-pressed={option.value === value}
        onClick={() => onPick(option.value)}
      >
        {option.label}
      </Button>
    ))}
  </fieldset>
);

/** Every published version, newest first, each one to look at again. */
const History = ({ tour, onView }: { tour: Tour; onView: (version: number) => void }) => {
  const { t } = useTranslation('tms');
  const history = useQuery(orpc.tours.revisions.queryOptions({ input: { id: tour.id } }));

  return (
    <>
      <ErrorText error={history.error} />
      <ol className="flex flex-col gap-1 text-sm">
        {(history.data ?? []).map((revision) => (
          <li key={revision.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex flex-wrap items-center gap-1">
              {t('Version {{version}}', { version: revision.version })} ·{' '}
              {dateTime(revision.createdAt.toISOString())} ·
              <MemberLink memberId={revision.publishedBy} members={memberQueries} />
            </span>
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('View version {{version}}', { version: revision.version })}
              onClick={() => onView(revision.version)}
            >
              {t('View')}
            </Button>
          </li>
        ))}
      </ol>
    </>
  );
};

/** What the public reads, what staff changed since, and publishing those changes. */
const Revisions = ({
  facts,
  onView,
  publication,
}: {
  facts: Facts;
  onView: (version: number) => void;
  publication: { disabled: boolean; confirm: () => void };
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { tour, state } = facts;

  if (!state.published) return null;

  const changed = state.changed;

  return (
    <section
      className="flex flex-col gap-2 rounded-lg border p-4 text-sm"
      aria-label={t('Versions')}
    >
      <p>{t('Last published {{at}}', { at: dateTime(state.published.createdAt.toISOString()) })}</p>
      {changed.length ? (
        <p className="text-warning-text">
          {t('Not published yet: {{changes}}', {
            changes: changed.map((field) => t(CHANGE_NAMES[field])).join(', '),
          })}
        </p>
      ) : (
        <p className="text-muted-foreground">{t('No changes since it was published.')}</p>
      )}
      {tour.status === 'published' && can('tms.tour.publish') && changed.length > 0 && (
        <Button
          disabled={publication.disabled || !facts.checks.every((check) => check.met)}
          onClick={publication.confirm}
        >
          {t('Publish changes')}
        </Button>
      )}
      <MoreFields>
        <OptionalSection label={t('Published versions')} icon={IconHistory}>
          <History tour={tour} onView={onView} />
        </OptionalSection>
      </MoreFields>
    </section>
  );
};

/** Bind confirmation to the exact draft preview the member is reading. */
const useReviewedPublication = (tour: Tour, preview: Outputs['tours']['preview'] | undefined) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const { dirty } = useBuilder();
  const writes = useTourWrites();
  const confirming = useRef(false);
  const after = useAfterChange([orpc.tours.key()]);
  const publish = useMutation(orpc.tours.publishChanges.mutationOptions(after));
  const first = useMutation(orpc.tours.setStatus.mutationOptions(after));
  const review = preview?.review;
  const disabled = dirty || writes || !review;

  const submit = async () => {
    if (disabled || !review || confirming.current) return;

    confirming.current = true;

    try {
      const accepted = await confirm({
        message: t('Publish tour version {{version}}?', { version: review.version }),
        options: {
          description: t(
            'Publish the saved preview of {{tour}}. The website will show this version wherever the tour is listed.',
            {
              tour: preview.words.name,
            },
          ),
          okLabel: t('Confirm publication'),
        },
      }).then(
        () => true,
        () => false,
      );

      if (!accepted) return;

      const input = { id: tour.id, reviewToken: review.token };

      if (tour.status === 'published') publish.mutate(input);
      else first.mutate({ ...input, status: 'published' });
    } finally {
      confirming.current = false;
    }
  };

  return {
    disabled,
    confirm: () => void submit(),
    error: publish.error ?? first.error,
    done: publish.isSuccess || first.isSuccess,
  };
};

const PublishActions = ({
  facts,
  publication,
  version,
  setVersion,
}: {
  facts: Facts;
  publication: ReturnType<typeof useReviewedPublication>;
  version: number;
  setVersion: (version: number) => void;
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { dirty } = useBuilder();
  const { tour } = facts;
  const status = useTourStatus(tour);

  return (
    <aside
      className="order-first flex flex-col gap-3 @3xl:order-none @3xl:w-80 @3xl:shrink-0"
      aria-label={t('Publishing')}
    >
      {dirty && (
        <output className="text-sm text-warning-text">
          {t('Save your changes or cancel them before publishing.')}
        </output>
      )}
      {facts.state.changed.length > 0 && version > 0 && (
        <p className="text-sm text-muted-foreground">
          {t('Press “With your changes” to review and publish them.')}
        </p>
      )}
      <ErrorText error={publication.error} />
      {publication.done && (
        <output className="text-sm text-success-text">{t('Tour version published.')}</output>
      )}
      <PublishChecklist tour={tour} publication={publication} />
      {tour.kind === 'product' && <WebsiteReadiness tour={tour} />}
      <Revisions facts={facts} onView={setVersion} publication={publication} />
      {tour.status === 'published' && can('tms.tour.publish') && (
        <Button variant="outline" disabled={status.pending} onClick={() => status.to('draft')}>
          {t('Unpublish')}
        </Button>
      )}
      {tour.kind === 'private' && (
        <p className="text-sm text-muted-foreground">
          {t('Private trip: one booking’s, never listed. Copy it to sell it.')}
        </p>
      )}
    </aside>
  );
};

/**
 * The tour as customers will read it, in either language: staff's draft, or a published
 * version. Beside it, what publishing needs and the versions. The API checks the same list and
 * the publish right, whatever this page shows.
 */
export const PublishStep = ({ facts }: { facts: Facts }) => {
  const { t } = useTranslation('tms');
  const { tour } = facts;
  const [picked, setLanguage] = useState<Language | null>(null);
  const [pickedVersion, setVersion] = useState(0);
  const changed = facts.state.changed.length > 0;
  const current = tour.status === 'published' ? facts.state.published?.version : undefined;
  // 0 is what staff have saved: shown until it is published, and whenever it has changed since.
  const version = pickedVersion || (changed ? 0 : (current ?? 0));
  const language = picked ?? tour.contentLanguage;

  const preview = useQuery(
    orpc.tours.preview.queryOptions({
      input: { id: tour.id, language, version: version || undefined },
    }),
  );

  const publication = useReviewedPublication(
    tour,
    preview.isFetching || preview.error ? undefined : preview.data,
  );

  const versions = [
    ...(changed || !current ? [{ value: 0, label: t('With your changes') }] : []),
    ...(current !== version && version > 0
      ? [{ value: version, label: t('Version {{version}}', { version }) }]
      : []),
    ...(current
      ? [
          {
            value: current,
            label: t('Published now'),
          },
        ]
      : []),
  ];

  return (
    <div className="@container">
      <div className="flex flex-col gap-4 @3xl:flex-row @3xl:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap gap-4">
            {versions.length > 1 && (
              <Choice
                legend={t('Version to preview')}
                options={versions}
                value={version}
                onPick={setVersion}
              />
            )}
            <Choice
              legend={t('Preview language')}
              options={[tour.contentLanguage, otherLanguage(tour.contentLanguage)].map((each) => ({
                value: each,
                label: t(LANGUAGE_NAMES[each]),
              }))}
              value={language}
              onPick={setLanguage}
            />
          </div>
          <TourPreview
            tour={tour}
            read={preview}
            version={version || undefined}
            current={current}
          />
        </div>
        <PublishActions
          facts={facts}
          publication={publication}
          version={version}
          setVersion={setVersion}
        />
      </div>
    </div>
  );
};
