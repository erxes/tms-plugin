import {
  IconArrowDown,
  IconArrowUp,
  IconPhotoStar,
  IconRefresh,
  IconTrash,
} from '@tabler/icons-react';
import { Badge, Button, Checkbox, Input, Label, useConfirm } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { type Language, LANGUAGE_NAMES, otherLanguage } from '@/tours/languages.ts';
import { PickFiles, useUploads } from './upload.tsx';

/** What a picture card shows of a tour picture or a day picture. */
export interface Picture {
  id: string;
  fileId: string;
  name: string;
  url: string;
  role?: string;
  altMn: string;
  altEn: string;
  captionMn: string;
  captionEn: string;
  decorative: boolean;
}

type Words = Pick<Picture, 'altMn' | 'altEn' | 'captionMn' | 'captionEn' | 'decorative'>;

const ALT = { mn: 'altMn', en: 'altEn' } as const;
const CAPTION = { mn: 'captionMn', en: 'captionEn' } as const;

/** Alt text publishing needs: in the tour's language, unless the picture is only decoration. */
const needsAlt = (picture: Words, base: Language) => !picture.decorative && !picture[ALT[base]];

/** A translation gap: the other language lacks alt text or a caption the tour's language has. */
export const untranslated = (picture: Words, base: Language) => {
  const other = otherLanguage(base);

  return (
    (!picture.decorative && !picture[ALT[other]]) ||
    (Boolean(picture[CAPTION[base]]) && !picture[CAPTION[other]])
  );
};

/** What a list of pictures can do; a day picture can't be a cover or be swapped in place. */
export interface PictureOps {
  save: (id: string, words: Partial<Words>) => void;
  remove: (picture: Picture) => void;
  replace?: (picture: Picture, fileId: string) => void;
  cover?: (picture: Picture) => void;
  move: (from: number, to: number) => void;
  pending: boolean;
  error: Error | null;
}

/** One language's alt text and caption, saved when the member leaves each field. */
const LanguageWords = ({
  picture,
  language,
  base,
  onSave,
}: {
  picture: Picture;
  language: Language;
  base: Language;
  onSave: (words: Partial<Words>) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const own = language === base;
  const alt = ALT[language];
  const caption = CAPTION[language];

  const save = (field: keyof Words) => (value: string) => {
    if (value.trim() !== picture[field]) onSave({ [field]: value });
  };

  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-xs font-medium">
        {t(LANGUAGE_NAMES[language])}
        {own ? ` · ${t('Base')}` : ''}
      </legend>
      <Label htmlFor={`${id}-alt`}>{t('Alt text')}</Label>
      <Input
        key={`alt-${picture[alt]}`}
        id={`${id}-alt`}
        maxLength={250}
        defaultValue={picture[alt]}
        placeholder={own ? t('What the picture shows') : picture[ALT[base]]}
        onBlur={(event) => save(alt)(event.target.value)}
      />
      <Label htmlFor={`${id}-caption`}>{t('Caption')}</Label>
      <Input
        key={`caption-${picture[caption]}`}
        id={`${id}-caption`}
        maxLength={500}
        defaultValue={picture[caption]}
        placeholder={own ? undefined : picture[CAPTION[base]]}
        onBlur={(event) => save(caption)(event.target.value)}
      />
    </fieldset>
  );
};

/** How complete the picture's words are: what publishing needs, then the translation. */
const WordsState = ({ picture, base }: { picture: Picture; base: Language }) => {
  const { t } = useTranslation('tms');

  if (needsAlt(picture, base)) return <Badge variant="warning">{t('Alt text needed')}</Badge>;

  if (untranslated(picture, base)) {
    return (
      <Badge variant="muted">
        {t('{{language}} missing', { language: t(LANGUAGE_NAMES[otherLanguage(base)]) })}
      </Badge>
    );
  }

  return <Badge variant="success">{t('Words complete')}</Badge>;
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
    await confirm({
      message: t('Remove this picture?'),
      options: { okLabel: t('Remove'), variants: { ok: 'destructive' } },
    });
    ops.remove(picture);
  };

  return (
    <div className="flex flex-wrap gap-1">
      {cover && picture.role !== 'cover' && (
        <Button size="sm" variant="ghost" disabled={ops.pending} onClick={() => cover(picture)}>
          <IconPhotoStar />
          {t('Make cover')}
        </Button>
      )}
      {index >= 0 && (
        <>
          <Button
            size="icon"
            variant="ghost"
            aria-label={t('Move {{name}} earlier', { name: picture.name })}
            disabled={index === 0 || ops.pending}
            onClick={() => ops.move(index, index - 1)}
          >
            <IconArrowUp />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={t('Move {{name}} later', { name: picture.name })}
            disabled={index === count - 1 || ops.pending}
            onClick={() => ops.move(index, index + 1)}
          >
            <IconArrowDown />
          </Button>
        </>
      )}
      {replace && (
        <PickFiles
          label={t('Replace')}
          icon={IconRefresh}
          disabled={sending || ops.pending}
          onFiles={(files) => send(files, (fileId) => replace(picture, fileId))}
        />
      )}
      <Button size="sm" variant="ghost" disabled={ops.pending} onClick={() => void drop()}>
        <IconTrash />
        {t('Remove')}
      </Button>
    </div>
  );
};

/** One picture: the image, its words in both languages, and what can be done to it. */
const PictureCard = ({
  picture,
  index,
  count,
  base,
  editable,
  ops,
}: {
  picture: Picture;
  index: number;
  count: number;
  base: Language;
  editable: boolean;
  ops: PictureOps;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const save = (words: Partial<Words>) => ops.save(picture.id, words);

  return (
    <li className="flex flex-col gap-2 rounded-lg border p-2">
      <div className="relative aspect-video overflow-hidden rounded-md bg-muted">
        <img
          src={picture.url}
          alt={picture[ALT[base]] || picture.name}
          className="size-full object-cover"
          loading="lazy"
        />
        {picture.role === 'cover' && (
          <Badge variant="success" className="absolute top-2 left-2">
            {t('Cover')}
          </Badge>
        )}
      </div>
      <WordsState picture={picture} base={base} />
      <fieldset disabled={!editable} className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Checkbox
            key={String(picture.decorative)}
            id={`${id}-decorative`}
            defaultChecked={picture.decorative}
            onCheckedChange={(checked) => save({ decorative: checked })}
          />
          <Label htmlFor={`${id}-decorative`}>{t('Decoration only: needs no alt text')}</Label>
        </div>
        {[base, otherLanguage(base)].map((language) => (
          <LanguageWords
            key={language}
            picture={picture}
            language={language}
            base={base}
            onSave={save}
          />
        ))}
      </fieldset>
      {editable && <PictureActions picture={picture} index={index} count={count} ops={ops} />}
    </li>
  );
};

/**
 * Pictures in their order, each with its words in both languages. `movable` gives each one's
 * place in the order it can be moved in: a cover always comes first and isn't moved.
 */
export const PictureList = ({
  label,
  pictures,
  movable,
  base,
  editable,
  ops,
}: {
  label: string;
  pictures: Picture[];
  movable: Picture[];
  base: Language;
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
          base={base}
          editable={editable}
          ops={ops}
        />
      ))}
    </ul>
  </>
);
