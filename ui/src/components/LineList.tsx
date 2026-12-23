import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, Textarea } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

export interface LineRow {
  key: string;
  text: string;
}

const MAX_LINES = 30;

let added = 0;

export const linesOf = (lines: string[]): LineRow[] =>
  lines.map((text, index) => ({ key: `saved-${index}`, text }));

export const textsOf = (rows: LineRow[]) => rows.map((row) => row.text.trim()).filter(Boolean);

type Translate = ReturnType<typeof useTranslation<'tms'>>['t'];

export const lineProblem = (rows: LineRow[], t: Translate) => {
  const texts = textsOf(rows).map((text) => text.toLowerCase());

  if (texts.some((text) => text.length > 120)) return t('Keep each line under 120 characters');

  return new Set(texts).size === texts.length ? undefined : t('Each line can appear only once');
};

export const LineList = ({
  rows,
  onChange,
  disabled,
  label,
  addLabel,
  empty,
}: {
  rows: LineRow[];
  onChange: (rows: LineRow[]) => void;
  disabled?: boolean;
  label: string;
  addLabel: string;
  empty: string;
}) => {
  const { t } = useTranslation('tms');

  const add = () => {
    added += 1;
    onChange([...rows, { key: `new-${added}`, text: '' }]);
  };

  return (
    <div className="flex flex-col gap-2">
      {rows.length ? (
        <ul className="flex flex-col gap-2" aria-label={label}>
          {rows.map((row) => (
            <li key={row.key} className="flex items-center gap-2">
              <Textarea
                rows={2}
                className="min-h-7 field-sizing-content resize-none"
                aria-label={label}
                value={row.text}
                maxLength={120}
                disabled={disabled}
                onChange={(event) =>
                  onChange(
                    rows.map((other) =>
                      other.key === row.key
                        ? { ...other, text: event.target.value.replace(/[\r\n]+/g, ' ') }
                        : other,
                    ),
                  )
                }
              />
              {!disabled && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('Remove')}
                  onClick={() => onChange(rows.filter((other) => other.key !== row.key))}
                >
                  <IconTrash />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
      {!disabled && rows.length < MAX_LINES && (
        <div>
          <Button type="button" variant="dashed" size="sm" onClick={add}>
            <IconPlus />
            {addLabel}
          </Button>
        </div>
      )}
    </div>
  );
};
