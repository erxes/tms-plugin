import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useHydrated } from './hydrated.ts';

/**
 * Copies `value` to the clipboard, saying so for a moment. Shows only once the page runs in the
 * browser, where the clipboard is; the value itself is always on the page to select.
 */
export const CopyButton = ({ value, label }: { value: string; label: string }) => {
  const { t } = useTranslation();
  const hydrated = useHydrated();
  const [copied, setCopied] = useState(false);

  if (!hydrated) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The browser refused the clipboard: the value stays on the page to select by hand.
      setCopied(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={t('Copy {{what}}', { what: label })}
      className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-sunken hover:text-ink"
    >
      {copied ? (
        <Check aria-hidden className="size-4 text-success" />
      ) : (
        <Copy aria-hidden className="size-4" />
      )}
      <output className="sr-only">{copied ? t('Copied') : ''}</output>
    </button>
  );
};
