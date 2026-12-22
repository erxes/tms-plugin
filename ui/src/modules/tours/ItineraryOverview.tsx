import { IconCalendar } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';
import { mealName } from './meals.ts';
import { fileUrl } from './pictures/upload.tsx';

type Version = Outputs['itineraries']['get'];

type Entry = Version['days'][number];

const span = (from: string | null, to: string | null) => [from, to].filter(Boolean).join(' – ');

const Facts = ({ entry }: { entry: Entry }) => {
  const { t } = useTranslation('tms');

  const facts = [
    [t('Location'), entry.location],
    [t('Time'), span(entry.startTime, entry.endTime)],
    [t('Meeting point'), [entry.meetingTime, entry.meetingPoint].filter(Boolean).join(' · ')],
    [t('Stay'), entry.accommodation],
    [t('Transport'), entry.transport],
    [t('Meals'), entry.meals.map((meal) => mealName(t, meal)).join(', ')],
    [t('Activities'), entry.activities.join(', ')],
  ].filter(([, value]) => value);

  if (!facts.length) return null;

  return (
    <dl className="flex flex-col gap-1 text-sm">
      {facts.map(([label, value]) => (
        <div key={label} className="flex gap-3">
          <dt className="w-28 shrink-0 text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
};

const Guidance = ({ entry }: { entry: Entry }) => {
  const { t } = useTranslation('tms');

  const notes = [
    [t('What to bring and wear'), entry.preparation],
    [t('Safety and accessibility'), entry.safety],
    [t('Optional activities'), entry.optionalActivities],
  ].filter(([, value]) => value);

  return notes.map(([label, value]) => (
    <p key={label} className="text-sm">
      <span className="font-medium">{label}: </span>
      <span className="whitespace-pre-line text-muted-foreground">{value}</span>
    </p>
  ));
};

const EntryView = ({ entry }: { entry: Entry }) => (
  <div className="flex min-w-0 flex-col gap-2 break-words">
    {entry.title && <h4 className="font-medium">{entry.title}</h4>}
    {entry.description && (
      <p className="whitespace-pre-line text-sm text-muted-foreground">{entry.description}</p>
    )}
    <Facts entry={entry} />
    <Guidance entry={entry} />
  </div>
);

const Photos = ({ urls, day }: { urls: { url: string; alt: string }[]; day: number }) => {
  const { t } = useTranslation('tms');

  if (!urls.length) return null;

  return (
    <ul aria-label={t('Pictures of day {{n}}', { n: day })} className="flex flex-wrap gap-2">
      {urls.map(({ url, alt }) => (
        <li key={url}>
          <img src={url} alt={alt} className="size-24 rounded-md object-cover" />
        </li>
      ))}
    </ul>
  );
};

const daysOf = (version: Version) => {
  const numbers = [
    ...new Set([...version.days, ...version.pictures].map((item) => item.dayNumber)),
  ].toSorted((a, b) => a - b);

  return numbers.map((day) => {
    const entries = version.days.filter((entry) => entry.dayNumber === day);
    const pictures = version.pictures.filter((picture) => picture.dayNumber === day);
    const known = new Set(pictures.map((picture) => picture.fileId));
    const older = entries.flatMap((entry) => entry.imageIds).filter((id) => !known.has(id));

    return {
      day,
      entries,
      photos: [
        ...pictures.map((picture) => ({ url: picture.url, alt: picture.altMn || picture.name })),
        ...[...new Set(older)].map((id) => ({ url: fileUrl(id), alt: '' })),
      ],
    };
  });
};

/** A saved version as travellers will read it: day by day, nothing to edit. */
export const ItineraryOverview = ({ version }: { version: Version }) => {
  const { t } = useTranslation('tms');
  const days = daysOf(version);

  return (
    <div className="flex min-w-0 flex-col gap-4 break-words">
      {version.coverImageId && (
        <img
          src={fileUrl(version.coverImageId)}
          alt={t('Cover image')}
          className="h-48 w-full rounded-lg object-cover"
        />
      )}
      {version.notes && (
        <p className="text-sm">
          <span className="font-medium">{t('Version notes')}: </span>
          <span className="whitespace-pre-line text-muted-foreground">{version.notes}</span>
        </p>
      )}
      {days.length ? (
        <ol className="flex flex-col gap-3">
          {days.map(({ day, entries, photos }) => (
            <li key={day} className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <IconCalendar aria-hidden className="size-4 text-primary-text" />
                {t('Day {{n}}', { n: day })}
              </h3>
              {entries.map((entry) => (
                <EntryView key={entry.id} entry={entry} />
              ))}
              <Photos urls={photos} day={day} />
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted-foreground">{t('This version has no days.')}</p>
      )}
    </div>
  );
};
