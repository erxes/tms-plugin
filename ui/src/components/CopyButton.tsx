import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/** Copies `value` to the clipboard and says so. */
export const CopyButton = ({ value, variant }: { value: string; variant?: 'ghost' }) => {
  const { t } = useTranslation('tms');
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
  };

  return (
    <Button size="sm" variant={variant} onClick={() => void copy()}>
      {copied ? t('Copied') : t('Copy')}
    </Button>
  );
};
