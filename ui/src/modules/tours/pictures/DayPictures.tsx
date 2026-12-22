import { useIsMutating } from '@tanstack/react-query';
import { IconPhotoPlus } from '@tabler/icons-react';
import { Spinner } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { newPicture, type DayPlan, type DraftPicture, type PlanDay } from '@/tours/dayPlan.ts';
import type { Language } from '@/tours/languages.ts';
import { PictureList, type PictureOps } from './Pictures.tsx';
import { PickFiles, useUploads } from './upload.tsx';

const append = (rows: DraftPicture[], photo: DraftPicture) =>
  rows.some((row) => row.fileId === photo.fileId) ? rows : [...rows, photo];

const usePhotoEdits = (day: PlanDay, plan: DayPlan): PictureOps => {
  const edit = (update: (rows: DraftPicture[]) => DraftPicture[]) =>
    plan.editPhotos(day.key, update);

  const uploading = useIsMutating({ mutationKey: ['tms', 'uploadImages'] });

  return {
    staged: true,
    pending: uploading > 0,
    error: null,
    save: (id, words) =>
      edit((rows) => rows.map((row) => (row.id === id ? { ...row, ...words } : row))),
    remove: (photo) => edit((rows) => rows.filter((row) => row.id !== photo.id)),
    replace: (photo, fileId, name) => {
      const fresh = newPicture(fileId, name);

      edit((rows) =>
        rows.some((row) => row.fileId === fileId)
          ? rows
          : rows.map((row) =>
              row.id === photo.id ? { ...fresh, id: row.id, savedId: row.savedId } : row,
            ),
      );
    },
    move: (from, to) =>
      edit((rows) => {
        const photo = rows[from];

        return photo ? rows.toSpliced(from, 1).toSpliced(to, 0, photo) : rows;
      }),
  };
};

const ReusePhoto = ({
  options,
  choose,
}: {
  options: DraftPicture[];
  choose: (row: DraftPicture) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();

  if (!options.length) return null;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
      <label htmlFor={id}>{t('Reuse an itinerary photo')}</label>
      <select
        id={id}
        value=""
        className="min-h-8 max-w-full rounded-md border bg-background px-2 text-foreground"
        onChange={(event) => {
          const selected = options.find((row) => row.fileId === event.target.value);

          if (selected) choose(selected);
        }}
      >
        <option value="">{t('Select photo')}</option>
        {options.map((row) => (
          <option key={row.fileId} value={row.fileId}>
            {row.name || t('Older day photo')}
          </option>
        ))}
      </select>
    </div>
  );
};

/** The old inline images and the day gallery are edited in one place and saved with the days. */
export const DayPictures = ({
  day,
  dayNumber,
  template,
  plan,
  base,
  editable,
}: {
  day: PlanDay;
  dayNumber: number;
  template?: boolean;
  plan: DayPlan;
  base: Language;
  editable: boolean;
}) => {
  const { t } = useTranslation('tms');
  const { send, sending } = useUploads();
  const ops = usePhotoEdits(day, plan);
  const used = new Set(day.pictures.map((row) => row.fileId));

  const candidates = [
    ...new Map(plan.days.flatMap((each) => each.pictures).map((row) => [row.fileId, row])).values(),
  ].filter((row) => !used.has(row.fileId));

  const add = (row: DraftPicture) => plan.editPhotos(day.key, (rows) => append(rows, row));
  const label = t('Pictures of day {{n}}', { n: dayNumber });

  const pictures = day.pictures.map((row) =>
    row.name ? row : { ...row, name: t('Older day photo') },
  );

  if (!pictures.length && !editable) return null;

  const picker = editable && (
    <PickFiles
      label={t('Add pictures')}
      icon={IconPhotoPlus}
      multiple
      disabled={sending}
      onFiles={(files) => send(files, (fileId, file) => add(newPicture(fileId, file.name)))}
    />
  );

  if (template && !pictures.length && !candidates.length && !sending) return picker;

  return (
    <div className="flex w-full min-w-0 flex-col gap-2 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium">{label}</span>
        {picker}
      </div>
      {editable && (
        <ReusePhoto
          options={candidates}
          choose={(row) => add({ ...row, id: crypto.randomUUID(), savedId: undefined })}
        />
      )}
      {sending && (
        <output className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-4" />
          {t('Uploading…')}
        </output>
      )}
      <PictureList
        label={label}
        pictures={pictures}
        movable={pictures}
        base={base}
        editable={editable}
        ops={ops}
      />
    </div>
  );
};
