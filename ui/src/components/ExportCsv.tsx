import { IconDownload } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { downloadCsv } from '../lib/csv.ts';

export const ExportCsv = ({
  name,
  header,
  rows,
}: {
  name: string;
  header: string[];
  rows: (string | number | null)[][];
}) => {
  const { t } = useTranslation('tms');

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={rows.length === 0}
      onClick={() =>
        downloadCsv(
          name,
          header.map((title) => t(title)),
          rows,
        )
      }
    >
      <IconDownload />
      {t('Export CSV')}
    </Button>
  );
};
