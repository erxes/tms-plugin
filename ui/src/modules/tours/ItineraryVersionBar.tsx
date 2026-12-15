import { IconPencil } from '@tabler/icons-react';
import { Button, Select } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { dateTime } from '~/lib/format.ts';

type Row = Outputs['itineraries']['list'][number];

export interface BarProps {
  rows: Row[];
  busy: boolean;
  onPick: (id: string) => void;
  onEdit: () => void;
}

/** Which version is open, and the one way to change the plan: edit its draft. */
export const VersionBar = ({
  rows,
  shown,
  busy,
  onPick,
  onEdit,
  children,
}: BarProps & { shown: Row | undefined; children?: ReactNode }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const label = (row: Row) => t('Version {{version}}', { version: row.version });

  return (
    <div className="flex flex-wrap items-center gap-2">
      {rows.length > 1 && shown && (
        <Select
          value={shown.id}
          disabled={busy}
          onValueChange={(next) => {
            if (typeof next === 'string') onPick(next);
          }}
        >
          <Select.Trigger aria-label={t('Version')} className="w-auto min-w-44">
            <Select.Value>{label(shown)}</Select.Value>
          </Select.Trigger>
          <Select.Content align="start">
            {rows.map((row) => (
              <Select.Item key={row.id} value={row.id}>
                {label(row)} · {row.status === 'draft' ? t('Draft') : t('Published')}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      )}
      {rows.length === 1 && shown && <h2 className="text-sm font-semibold">{label(shown)}</h2>}
      {shown && <StatusBadge status={shown.status} />}
      {shown?.publishedAt && (
        <p className="text-xs text-muted-foreground">
          {t('Published {{at}}', { at: dateTime(shown.publishedAt) })}
        </p>
      )}
      {!rows.length && <p className="text-sm text-muted-foreground">{t('No itinerary yet')}</p>}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {can('tms.tour.manage') && shown?.status !== 'draft' && (
          <Button disabled={busy} onClick={onEdit}>
            <IconPencil />
            {rows.length ? t('Edit itinerary') : t('Start itinerary')}
          </Button>
        )}
        {children}
      </div>
    </div>
  );
};
