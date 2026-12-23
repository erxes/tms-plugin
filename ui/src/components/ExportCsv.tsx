import { IconDownload } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { notifySuccess } from '~/lib/mutate.ts';
import { type Cell, downloadCsv } from '~/lib/csv.ts';

export const ExportCsv = ({
  name,
  header,
  rows,
  variant = 'outline',
}: {
  name: string;
  header: string[];
  rows: Cell[][] | (() => Cell[][]);
  variant?: 'outline' | 'secondary';
}) => {
  const { t } = useTranslation('tms');

  const download = useMutation({
    mutationFn: async () =>
      downloadCsv(
        name,
        header.map((title) => t(title)),
        typeof rows === 'function' ? rows() : rows,
      ),
    onSuccess: () => notifySuccess(t('CSV file ready')),
    onError: () => {
      toast({ variant: 'destructive', title: t('Could not export CSV') });
    },
  });

  return (
    <Button
      type="button"
      variant={variant}
      size={variant === 'outline' ? 'sm' : 'default'}
      disabled={download.isPending || (Array.isArray(rows) && !rows.length)}
      onClick={() => download.mutate()}
    >
      <IconDownload />
      {t('Export CSV')}
    </Button>
  );
};
