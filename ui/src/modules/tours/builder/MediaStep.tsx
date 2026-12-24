import { IconPhotoDown } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText, Section } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { useAfterChange, useChangeEffects } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { PictureList, type PictureOps } from '@/tours/pictures/Pictures.tsx';
import { useUploads } from '@/tours/pictures/upload.tsx';
import { AddTile } from '@/tours/AddTile.tsx';
import { useBuilder } from './state.tsx';
import type { Picture } from './steps.ts';

/** What the tour's pictures can do: cover, order, replace and remove, through the API. */
const useTourPictureOps = (tour: Tour, pictures: Picture[]): PictureOps => {
  const { saved } = useBuilder();
  const { release } = useUploads();
  const after = useAfterChange([orpc.media.key(), orpc.tours.key()], saved);
  const cover = useMutation(orpc.media.setCover.mutationOptions(after));
  const reorder = useMutation(orpc.media.reorder.mutationOptions(after));

  const remove = useMutation(
    orpc.media.remove.mutationOptions(
      useAfterChange(
        [orpc.media.key(), orpc.tours.key()],
        (done: { fileId: string; stillUsed: boolean }) => {
          if (!done.stillUsed) release(done.fileId);
        },
      ),
    ),
  );

  const replace = useMutation(
    orpc.media.replace.mutationOptions({
      onSuccess: useChangeEffects(
        [orpc.media.key(), orpc.tours.key()],
        (done: { released: { fileId: string; stillUsed: boolean } }) => {
          if (!done.released.stillUsed) release(done.released.fileId);
        },
      ).onSuccess,
    }),
  );

  const covers = pictures.filter((picture) => picture.role === 'cover');
  const gallery = pictures.filter((picture) => picture.role === 'gallery');

  return {
    remove: (picture) => remove.mutate({ id: picture.id }),
    replace: (picture, fileId) => replace.mutateAsync({ id: picture.id, fileId }),
    cover: (picture) => cover.mutate({ id: picture.id }),
    // A gallery picture moves; the cover always shows first.
    move: (from, to) => {
      const ids = gallery.map((picture) => picture.id);
      const [moved] = ids.splice(from, 1);

      if (moved) {
        ids.splice(to, 0, moved);
        reorder.mutate({ tourId: tour.id, ids: [...covers.map((picture) => picture.id), ...ids] });
      }
    },
    pending: cover.isPending || reorder.isPending || remove.isPending,
    error: cover.error ?? reorder.error ?? remove.error ?? replace.error,
  };
};

const useAddPictures = () => {
  const { saved } = useBuilder();
  const { send, sending } = useUploads();

  const add = useMutation(
    orpc.media.add.mutationOptions({
      onSuccess: useChangeEffects([orpc.media.key(), orpc.tours.key()], saved).onSuccess,
    }),
  );

  // A tour's core product may have photos of its own: they become the tour's only when asked.
  const importPhotos = useMutation(
    orpc.media.importProductPhotos.mutationOptions(
      useAfterChange([orpc.media.key(), orpc.tours.key()], saved),
    ),
  );

  return { add, send, sending, importPhotos };
};

/** The tour's pictures, kept in core's file storage: a cover and a gallery in order. */
export const MediaStep = ({ tour, pictures }: { tour: Tour; pictures: Picture[] }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const editable = can('tms.tour.manage');
  const { add, send, sending, importPhotos } = useAddPictures();
  const ops = useTourPictureOps(tour, pictures);
  const uploading = sending || add.isPending;
  const gallery = pictures.filter((picture) => picture.role === 'gallery');

  return (
    <Section
      title={t('Pictures ({{count}})', { count: pictures.length })}
      actions={
        editable &&
        tour.productId && (
          <Button
            type="button"
            variant="outline"
            disabled={importPhotos.isPending}
            onClick={() => importPhotos.mutate({ tourId: tour.id })}
          >
            <IconPhotoDown />
            {t("Add the product's photos")}
          </Button>
        )
      }
    >
      <ErrorText error={add.error ?? importPhotos.error} />
      {importPhotos.data && (
        <output className="text-sm text-muted-foreground">
          {importPhotos.data.length
            ? t('{{count}} photos added from the product', { count: importPhotos.data.length })
            : t('The product has no photos the tour lacks')}
        </output>
      )}
      <p className="text-xs text-muted-foreground">
        {t('The cover shows first on the website, the others in this order.')}
      </p>
      {pictures.length > 0 && (
        <PictureList
          label={t('Pictures')}
          pictures={pictures}
          movable={gallery}
          editable={editable}
          ops={ops}
        />
      )}
      {editable ? (
        <AddTile
          label={t('Pictures')}
          title={uploading ? t('Uploading…') : t('Add pictures')}
          hint={uploading ? undefined : t('or drop them here')}
          className={pictures.length ? 'min-h-20' : 'min-h-48'}
          uploading={uploading}
          multiple
          onFiles={(files) => send(files, (fileId) => add.mutateAsync({ tourId: tour.id, fileId }))}
        />
      ) : (
        !pictures.length && <p className="text-sm text-muted-foreground">{t('No pictures yet')}</p>
      )}
    </Section>
  );
};
