import { IconArchive } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { toast, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type BulkAction, type BulkCsv, SelectionBar } from '~/components/SelectionBar.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { reasonsOf, notifySuccess, useChangeEffects } from '~/lib/mutate.ts';
import { client, orpc } from '~/orpc.ts';

const CSV: BulkCsv<Tour> = {
  name: 'tours',
  header: ['Name', 'Code', 'Destination', 'Days', 'Status'],
  line: (row) => [row.name, row.code, row.destination, row.durationDays, row.status],
};

/** Archiving a tour archives its product in core too, one call per tour; answers the refusals. */
const archiveAll = async (rows: Tour[]) => {
  const results = await Promise.allSettled(
    rows
      .filter((tour) => tour.status !== 'archived')
      .map((tour) => client.tours.setStatus({ id: tour.id, status: 'archived' })),
  );

  return results.flatMap((result) =>
    result.status === 'rejected' && result.reason instanceof Error ? [result.reason] : [],
  );
};

const useArchive = (): BulkAction<Tour> => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();

  const archive = useMutation({
    mutationFn: archiveAll,
    ...useChangeEffects([orpc.tours.key()], (refused: Error[]) => {
      const [first] = refused;

      if (first)
        toast({
          variant: 'destructive',
          title: t('{{count}} tours were not archived', { count: refused.length }),
          description: reasonsOf(first).join('; '),
        });
      else notifySuccess(t('Tours archived'));
    }),
  });

  return {
    label: 'Archive',
    icon: IconArchive,
    destructive: true,
    run: (rows, done) =>
      void confirm({
        message: t('Archive {{count}} tours?', { count: rows.length }),
        options: {
          description: t('Archived tours and their products stop selling.'),
          okLabel: t('Archive'),
          variants: { ok: 'destructive' },
        },
      }).then(() => archive.mutate(rows, { onSuccess: done })),
  };
};

/** Export or archive the ticked tours. */
export const TourBulk = ({ rows }: { rows: Tour[] }) => {
  const { can } = useAccess();
  const archive = useArchive();

  return <SelectionBar rows={rows} csv={CSV} actions={can('tms.tour.publish') ? [archive] : []} />;
};
