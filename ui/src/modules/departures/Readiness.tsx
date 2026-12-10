import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText, Section } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure, Outputs } from '~/lib/api.ts';
import { sayOf, useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { DepartureCommitments } from '@/suppliers/Commitments.tsx';
import { Tasks } from './Tasks.tsx';

type Note = Outputs['operations']['readiness']['blocking'][number];

const Notes = ({ items, tone }: { items: Note[]; tone: 'blocking' | 'warning' }) =>
  items.length ? (
    <ul
      className={
        tone === 'blocking'
          ? 'list-disc pl-5 text-sm text-destructive-text'
          : 'list-disc pl-5 text-sm text-muted-foreground'
      }
    >
      {items.map((item) => (
        <li key={item.reason}>{sayOf(item)}</li>
      ))}
    </ul>
  ) : null;

/** What stops the departure from leaving, and the task checklist behind it. */
export const Readiness = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  const readiness = useQuery(
    orpc.operations.readiness.queryOptions({ input: { id: departure.id } }),
  );

  const mark = useMutation(
    orpc.operations.markReady.mutationOptions(
      useAfterChange([orpc.operations.key(), orpc.departures.key()]),
    ),
  );

  const data = readiness.data;
  const ready = departure.readyAt !== null;

  const changeable =
    can('tms.operation.manage') && (departure.status === 'open' || departure.status === 'closed');

  return (
    <div className="flex flex-col gap-6">
      <Section
        title={
          data
            ? t('Checklist: {{done}} of {{total}} required tasks done', {
                done: data.checklist.done,
                total: data.checklist.total,
              })
            : t('Readiness')
        }
        actions={
          changeable && (
            <Button
              variant={ready ? 'outline' : 'default'}
              disabled={mark.isPending || (!ready && !data?.ready)}
              onClick={() => mark.mutate({ id: departure.id, ready: !ready })}
            >
              {ready ? t('Mark not ready') : t('Mark ready')}
            </Button>
          )
        }
      >
        <ErrorText error={readiness.error ?? mark.error} />
        {ready && Boolean(data?.blocking.length) && (
          <p className="text-sm text-destructive-text">
            {t('This departure was signed off earlier. Resolve the blockers before starting.')}
          </p>
        )}
        {data && <Notes items={data.blocking} tone="blocking" />}
        {data && <Notes items={data.warnings} tone="warning" />}
        {data?.ready && !ready && <p className="text-sm">{t('Nothing blocks this departure.')}</p>}
      </Section>
      <DepartureCommitments departure={departure} />
      <Tasks departure={departure} />
    </div>
  );
};
