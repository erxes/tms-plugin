import { IconCalendarEvent, IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, Input, useOpenRecord } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataList } from '../components/DataList.tsx';
import { ErrorText, Field, Page } from '../components/Page.tsx';
import { isoDay, label } from '../lib/format.ts';
import { useAccess } from '../lib/access.tsx';
import { DEPARTURE_STATUSES } from '../lib/options.ts';
import { DEPARTURE } from '../lib/records.ts';
import { orpc } from '../orpc.ts';
import { DEPARTURE_COLUMNS } from './columns.tsx';

type Status = (typeof DEPARTURE_STATUSES)[number];

const StatusFilter = ({
  value,
  onChange,
}: {
  value: Status | undefined;
  onChange: (next: Status | undefined) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex flex-wrap gap-1">
      {[undefined, ...DEPARTURE_STATUSES].map((status) => (
        <Button
          key={status ?? 'all'}
          size="sm"
          variant={value === status ? 'secondary' : 'ghost'}
          aria-pressed={value === status}
          onClick={() => onChange(status)}
        >
          {status ? t(label(status)) : t('All')}
        </Button>
      ))}
    </div>
  );
};

/** Departures in a date range, across tours. */
export const DeparturesPage = () => {
  const { t } = useTranslation('tms');
  const [range, setRange] = useState({ from: isoDay(-7), to: isoDay(90) });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<Status | undefined>();
  const { can } = useAccess();
  const { openNew } = useOpenRecord();

  const departures = useQuery(
    orpc.departures.list.queryOptions({
      input: {
        from: range.from || undefined,
        to: range.to || undefined,
        status,
        search: search || undefined,
        limit: 200,
      },
    }),
  );

  return (
    <Page
      icon={IconCalendarEvent}
      crumbs={[{ label: t('Departures') }]}
      actions={
        can('tms.departure.manage') && (
          <Button onClick={() => openNew(DEPARTURE)}>
            <IconPlus />
            {t('New departure')}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('From')} htmlFor="departures-from">
            <Input
              id="departures-from"
              type="date"
              value={range.from}
              onChange={(event) => setRange({ ...range, from: event.target.value })}
            />
          </Field>
          <Field label={t('To')} htmlFor="departures-to">
            <Input
              id="departures-to"
              type="date"
              value={range.to}
              onChange={(event) => setRange({ ...range, to: event.target.value })}
            />
          </Field>
          <Field label={t('Search')} htmlFor="departures-search">
            <Input
              id="departures-search"
              type="search"
              placeholder={t('Departure code')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </Field>
        </div>
        <StatusFilter value={status} onChange={setStatus} />
        <ErrorText error={departures.error} />
        <DataList
          rows={departures.data ?? []}
          rowKey={(row) => row.id}
          columns={DEPARTURE_COLUMNS}
          empty={departures.isPending ? t('Loading…') : t('No departures in this period')}
        />
      </div>
    </Page>
  );
};
