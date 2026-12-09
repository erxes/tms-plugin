import { Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** A number of travellers of one kind, with buttons to change it; the bounds come from the page. */
export const Counter = ({
  label,
  hint,
  value,
  min,
  max,
  onChange,
  disabled = false,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}) => {
  const { t } = useTranslation();

  return (
    <fieldset className="flex min-w-0 items-center justify-between gap-4 py-3">
      <legend className="sr-only">{label}</legend>
      <div aria-hidden className="flex min-w-0 flex-col">
        <span className="font-medium text-ink">{label}</span>
        {hint && <span className="text-sm text-muted">{hint}</span>}
      </div>
      {hint && <p className="sr-only">{hint}</p>}
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label={t('Fewer: {{what}}', { what: label })}
          disabled={disabled || value <= min}
          onClick={() => onChange(value - 1)}
          className="flex size-10 items-center justify-center rounded-full border border-line-strong text-ink transition hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Minus aria-hidden className="size-4" />
        </button>
        <output aria-live="polite" className="w-6 text-center text-lg font-semibold tabular-nums">
          {value}
        </output>
        <button
          type="button"
          aria-label={t('More: {{what}}', { what: label })}
          disabled={disabled || value >= max}
          onClick={() => onChange(value + 1)}
          className="flex size-10 items-center justify-center rounded-full border border-line-strong text-ink transition hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus aria-hidden className="size-4" />
        </button>
      </div>
    </fieldset>
  );
};
