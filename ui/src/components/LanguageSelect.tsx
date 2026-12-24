import { Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Language, LANGUAGE_NAMES, otherLanguage } from '@/tours/languages.ts';

/** How far a translation is: the fields it still lacks, or null before any is translated. */
export type Missing = number | null;

/** Said beside each language in the list: the record's own, or how far its translation is. */
const LanguageState = ({ own, missing }: { own: boolean; missing: Missing }) => {
  const { t } = useTranslation('tms');

  if (own) return <span className="text-xs text-muted-foreground">{t('Base')}</span>;

  if (missing === 0) return <span className="text-xs text-success-text">{t('Translated')}</span>;

  return (
    <span className="text-xs text-warning-text">
      {missing === null
        ? t('Not translated')
        : t('Not translated: {{fields}}', { fields: missing })}
    </span>
  );
};

/** Picks the language the fields under it are filled in: the record's own, or its translation. */
export const LanguageSelect = ({
  id,
  base,
  value,
  missing,
  onPick,
}: {
  id: string;
  base: Language;
  value: Language;
  missing: Missing;
  onPick: (language: Language) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <Select value={value} onValueChange={onPick}>
      <Select.Trigger id={id} variant="bordered">
        <span className="flex-1 text-left">{t(LANGUAGE_NAMES[value])}</span>
      </Select.Trigger>
      <Select.Content align="end">
        {[base, otherLanguage(base)].map((language) => (
          <Select.Item key={language} value={language}>
            <span className="flex flex-1 items-center justify-between gap-4 whitespace-nowrap">
              {t(LANGUAGE_NAMES[language])}
              <LanguageState own={language === base} missing={missing} />
            </span>
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};
