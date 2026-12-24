import {
  IconArrowDown,
  IconArrowUp,
  IconPhotoStar,
  IconRefresh,
  IconTrash,
} from '@tabler/icons-react';
import { Button, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { PickFiles, useUploads } from './upload.tsx';

/** What a picture card shows of a tour picture or a day picture. */
export interface Picture {
  id: string;
  fileId: string;
  name: string;
  url: string;
  role?: string;
}

/** What a list of pictures can do; a day picture has no cover role. */
export interface PictureOps {
  remove: (picture: Picture) => void;
  replace?: (picture: Picture, fileId: string, name: string) => void | Promise<unknown>;
  cover?: (picture: Picture) => void;
  move: (from: number, to: number) => void;
  staged?: boolean;
  pending: boolean;
  error: Error | null;
}

const PictureMoves = ({
  name,
  index,
  count,
  ops,
}: {
  name: string;
  index: number;
  count: number;
  ops: PictureOps;
}) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label={t('Move {{name}} earlier', { name })}
        disabled={index === 0 || ops.pending}
        onClick={() => ops.move(index, index - 1)}
      >
        <IconArrowUp />
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label={t('Move {{name}} later', { name })}
        disabled={index === count - 1 || ops.pending}
        onClick={() => ops.move(index, index + 1)}
      >
        <IconArrowDown />
      </Button>
    </>
  );
};

/** Make it the cover, move it, put another file in its place, or take it off. */
const PictureActions = ({
  picture,
  index,
  count,
  ops,
}: {
  picture: Picture;
  index: number;
  count: number;
  ops: PictureOps;
}) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const { send, sending } = useUploads();
  const { replace, cover } = ops;

  const drop = async () => {
    const accepted = await confirm({
      message: t('Remove this picture?'),
      options: { okLabel: t('Remove'), variants: { ok: 'destructive' } },
    }).then(
      () => true,
      () => false,
    );

    if (accepted) ops.remove(picture);
  };

  return (
    <div className="flex flex-wrap items-center gap-1">
      {cover && picture.role !== 'cover' && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={ops.pending}
          onClick={() => cover(picture)}
        >
          <IconPhotoStar />
          {t('Make cover')}
        </Button>
      )}
      {index >= 0 && <PictureMoves name={picture.name} index={index} count={count} ops={ops} />}
      {replace && (
        <PickFiles
          label={t('Replace')}
          icon={IconRefresh}
          compact
          disabled={sending || ops.pending}
          onFiles={(files) => send(files, (fileId, file) => replace(picture, fileId, file.name))}
        />
      )}
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label={t('Remove')}
        title={t('Remove')}
        disabled={ops.pending}
        onClick={() => void drop()}
      >
        <IconTrash />
      </Button>
    </div>
  );
};

/** One picture and what can be done to it. */
const PictureCard = ({
  picture,
  index,
  count,
  editable,
  ops,
}: {
  picture: Picture;
  index: number;
  count: number;
  editable: boolean;
  ops: PictureOps;
}) => {
  const { t } = useTranslation('tms');

  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-lg border p-2">
      <div className="relative aspect-video overflow-hidden rounded-md bg-muted">
        <img
          src={picture.url}
          alt={picture.name}
          className="size-full object-cover"
          loading="lazy"
        />
        {picture.role === 'cover' && (
          <span className="absolute top-2 left-2 rounded bg-background px-2 py-0.5 text-xs font-medium shadow-sm">
            {t('Cover')}
          </span>
        )}
      </div>
      {ops.staged && (
        <a
          className="break-words text-xs underline"
          href={picture.url}
          target="_blank"
          rel="noreferrer"
        >
          {t('Preview {{name}}', { name: picture.name })}
        </a>
      )}
      {editable && <PictureActions picture={picture} index={index} count={count} ops={ops} />}
    </li>
  );
};

/**
 * Pictures in their order. `movable` gives each one's
 * place in the order it can be moved in: a cover always comes first and isn't moved.
 */
export const PictureList = ({
  label,
  pictures,
  movable,
  editable,
  ops,
}: {
  label: string;
  pictures: Picture[];
  movable: Picture[];
  editable: boolean;
  ops: PictureOps;
}) => (
  <>
    <ErrorText error={ops.error} />
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label={label}>
      {pictures.map((picture) => (
        <PictureCard
          key={picture.id}
          picture={picture}
          index={movable.indexOf(picture)}
          count={movable.length}
          editable={editable}
          ops={ops}
        />
      ))}
    </ul>
  </>
);
