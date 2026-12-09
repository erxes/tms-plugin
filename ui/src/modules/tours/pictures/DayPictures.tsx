import { IconPhotoPlus } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Spinner } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { Language } from '@/tours/languages.ts';
import { PictureList, type PictureOps } from './Pictures.tsx';
import { PickFiles, useUploads } from './upload.tsx';

export type DayPicture = Outputs['dayMedia']['list'][number];

/** Each picture's words save on their own: the itinerary form around them is not changed. */
const isolate = (event: { stopPropagation: () => void }) => event.stopPropagation();

/** What a day's pictures can do: words, order and removal, through the API. */
const useDayPictureOps = (
  itineraryId: string,
  dayNumber: number,
  pictures: DayPicture[],
  onSaved?: () => void,
) => {
  const { release } = useUploads();
  const after = useAfterChange([orpc.dayMedia.key(), orpc.tours.key()], onSaved);
  const add = useMutation(orpc.dayMedia.add.mutationOptions(after));
  const update = useMutation(orpc.dayMedia.update.mutationOptions(after));
  const reorder = useMutation(orpc.dayMedia.reorder.mutationOptions(after));

  const remove = useMutation(
    orpc.dayMedia.remove.mutationOptions(
      useAfterChange(
        [orpc.dayMedia.key(), orpc.tours.key()],
        (done: { fileId: string; stillUsed: boolean }) => {
          if (!done.stillUsed) release(done.fileId);
        },
      ),
    ),
  );

  const ops: PictureOps = {
    save: (id, words) => update.mutate({ id, ...words }),
    remove: (picture) => remove.mutate({ id: picture.id }),
    move: (from, to) => {
      const ids = pictures.map((picture) => picture.id);
      const [moved] = ids.splice(from, 1);

      if (moved) {
        ids.splice(to, 0, moved);
        reorder.mutate({ itineraryId, dayNumber, ids });
      }
    },
    pending: add.isPending || update.isPending || reorder.isPending || remove.isPending,
    error: add.error ?? update.error ?? reorder.error ?? remove.error,
  };

  return { add, ops };
};

/**
 * One day's pictures in an itinerary version, in order, with their words in both languages. A
 * draft's change at once; a published version's only show, as its days do.
 */
export const DayPictures = ({
  itineraryId,
  dayNumber,
  pictures,
  base,
  editable,
  onSaved,
}: {
  itineraryId: string;
  dayNumber: number;
  pictures: DayPicture[];
  base: Language;
  editable: boolean;
  onSaved?: () => void;
}) => {
  const { t } = useTranslation('tms');
  const { send, sending } = useUploads();
  const { add, ops } = useDayPictureOps(itineraryId, dayNumber, pictures, onSaved);

  if (!pictures.length && !editable) return null;

  return (
    <div className="flex flex-col gap-2 border-t pt-3" onInput={isolate} onChange={isolate}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {t('Pictures of day {{n}}', { n: dayNumber })}
        </span>
        {editable && (
          <PickFiles
            label={t('Add pictures')}
            icon={IconPhotoPlus}
            multiple
            disabled={sending}
            onFiles={(files) =>
              send(files, (fileId) => add.mutate({ itineraryId, dayNumber, fileId }))
            }
          />
        )}
      </div>
      {(sending || add.isPending) && (
        <output className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-4" />
          {t('Uploading…')}
        </output>
      )}
      <PictureList
        label={t('Pictures of day {{n}}', { n: dayNumber })}
        pictures={pictures}
        movable={pictures}
        base={base}
        editable={editable}
        ops={ops}
      />
    </div>
  );
};
