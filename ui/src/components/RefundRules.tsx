import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, InputGroup } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

export interface RefundTier {
  daysBefore: number;
  refundPercent: number;
}

export interface RefundRow {
  key: string;
  days: string;
  percent: string;
}

const MAX_DAYS = 3650;
const MAX_ROWS = 20;

export const rowsOf = (tiers: RefundTier[]): RefundRow[] =>
  tiers.map((tier, index) => ({
    key: `saved-${index}`,
    days: String(tier.daysBefore),
    percent: String(tier.refundPercent),
  }));

const whole = (text: string, max: number) => {
  const value = Number(text);

  return text.trim() !== '' && Number.isInteger(value) && value >= 0 && value <= max ? value : null;
};

export const tiersOf = (rows: RefundRow[]): RefundTier[] =>
  rows
    .map((row) => ({
      daysBefore: whole(row.days, MAX_DAYS),
      refundPercent: whole(row.percent, 100),
    }))
    .filter((tier): tier is RefundTier => tier.daysBefore !== null && tier.refundPercent !== null)
    .toSorted((a, b) => b.daysBefore - a.daysBefore);

type Translate = ReturnType<typeof useTranslation<'tms'>>['t'];

export const refundProblem = (rows: RefundRow[], t: Translate) => {
  if (rows.some((row) => whole(row.days, MAX_DAYS) === null)) {
    return t('Days must be a whole number from 0 to {{max}}', { max: MAX_DAYS });
  }

  if (rows.some((row) => whole(row.percent, 100) === null)) {
    return t('Refund must be a whole percent from 0 to 100');
  }

  const days = rows.map((row) => Number(row.days));

  if (new Set(days).size !== days.length) {
    return t('Two rules start on the same day');
  }

  return undefined;
};

/** Each rule as a plain sentence, longest notice first, ending with what a late cancellation gets. */
const refundLines = (tiers: RefundTier[], t: Translate) => {
  const lines = tiers.map((tier, index) => {
    const upper = index === 0 ? null : (tiers[index - 1]?.daysBefore ?? 0) - 1;

    const when =
      upper === null
        ? t('{{days}}+ days before', { days: tier.daysBefore })
        : upper === tier.daysBefore
          ? t('{{days}} days before', { days: tier.daysBefore })
          : t('{{from}}–{{to}} days before', {
              from: tier.daysBefore,
              to: upper,
            });

    return {
      when: tier.daysBefore === 0 && upper === null ? t('Any time') : when,
      percent: tier.refundPercent,
    };
  });

  const last = tiers.at(-1);

  if (!last) return [{ when: t('Any time'), percent: 0 }];

  if (last.daysBefore > 0) {
    lines.push({
      when: t('Under {{days}} days', { days: last.daysBefore }),
      percent: 0,
    });
  }

  return lines;
};

export const refundSummary = (tiers: RefundTier[], t: Translate) =>
  tiers.length
    ? refundLines(tiers, t)
        .map((line) => `${line.when}: ${line.percent}%`)
        .join(' · ')
    : '';

let added = 0;

const RuleRow = ({
  row,
  disabled,
  onChange,
  onRemove,
}: {
  row: RefundRow;
  disabled?: boolean;
  onChange: (part: Partial<RefundRow>) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <li className="flex items-center gap-2">
      <InputGroup className="w-44">
        <InputGroup.Input
          aria-label={t('Days before the start')}
          inputMode="numeric"
          value={row.days}
          disabled={disabled}
          onChange={(event) => onChange({ days: event.target.value })}
        />
        <InputGroup.Addon align="end">{t('days before')}</InputGroup.Addon>
      </InputGroup>
      <InputGroup className="w-28">
        <InputGroup.Input
          aria-label={t('Percent refunded')}
          inputMode="numeric"
          value={row.percent}
          disabled={disabled}
          onChange={(event) => onChange({ percent: event.target.value })}
        />
        <InputGroup.Addon align="end">%</InputGroup.Addon>
      </InputGroup>
      {!disabled && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('Remove rule')}
          onClick={onRemove}
        >
          <IconTrash />
        </Button>
      )}
    </li>
  );
};

const Preview = ({ rows }: { rows: RefundRow[] }) => {
  const { t } = useTranslation('tms');

  return (
    <ul className="flex flex-col gap-1 rounded-md bg-muted px-3 py-2 text-sm">
      {refundLines(tiersOf(rows), t).map((line) => (
        <li key={line.when} className="flex justify-between gap-4">
          <span className="text-muted-foreground">{line.when}</span>
          <span className="tabular-nums">
            {line.percent === 0
              ? t('No refund')
              : t('{{percent}}% back', { percent: line.percent })}
          </span>
        </li>
      ))}
    </ul>
  );
};

/** Rules a person edits as rows: "N days or more before the start, refund P %". */
export const RefundRules = ({
  rows,
  onChange,
  disabled,
  whenEmpty,
}: {
  rows: RefundRow[];
  onChange: (rows: RefundRow[]) => void;
  disabled?: boolean;
  whenEmpty?: string;
}) => {
  const { t } = useTranslation('tms');

  const add = () => {
    const lowest = Math.min(...rows.map((row) => Number(row.days) || 0));

    added += 1;
    onChange([
      ...rows,
      {
        key: `new-${added}`,
        days: String(rows.length ? Math.floor(lowest / 2) : 30),
        percent: rows.length ? '0' : '100',
      },
    ]);
  };

  return (
    <div className="flex max-w-md flex-col gap-3">
      {rows.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t('Refund rules')}>
          <li aria-hidden className="flex gap-2 text-xs text-muted-foreground">
            <span className="w-44">{t('Cancelled at least')}</span>
            <span className="w-28">{t('Money back')}</span>
          </li>
          {rows.map((row) => (
            <RuleRow
              key={row.key}
              row={row}
              disabled={disabled}
              onChange={(part) =>
                onChange(
                  rows.map((other) => (other.key === row.key ? { ...other, ...part } : other)),
                )
              }
              onRemove={() => onChange(rows.filter((other) => other.key !== row.key))}
            />
          ))}
        </ul>
      )}
      {!disabled && rows.length < MAX_ROWS && (
        <div>
          <Button type="button" variant="dashed" size="sm" onClick={add}>
            <IconPlus />
            {rows.length ? t('Add a rule') : t('Add a refund rule')}
          </Button>
        </div>
      )}
      {rows.length === 0 && whenEmpty ? (
        <p className="text-sm text-muted-foreground">{whenEmpty}</p>
      ) : (
        <Preview rows={rows} />
      )}
    </div>
  );
};
