import { IconPlus, IconUsersGroup } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CurrencyInput } from '../components/CurrencyInput.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { FormInput, FormSelect, FormSheet, FormTextarea, SaveForm } from '../components/Forms.tsx';
import { ErrorText, Page } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Resource } from '../lib/api.ts';
import { list, optionalInt, text } from '../lib/form.ts';
import { label, money, toMajor, toMinor } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { oneOf, RESOURCE_STATUSES, RESOURCE_TYPES } from '../lib/options.ts';
import { orpc } from '../orpc.ts';
import { RowButton } from '../components/Cells.tsx';

const fieldsOf = (form: FormData) => {
  const currency = text(form, 'currency').toUpperCase() || null;
  const rate = text(form, 'costRate');

  return {
    type: oneOf(RESOURCE_TYPES, text(form, 'type')),
    name: text(form, 'name'),
    status: oneOf(RESOURCE_STATUSES, text(form, 'status')),
    capacity: optionalInt(form, 'capacity'),
    skills: list(form, 'skills'),
    languages: list(form, 'languages'),
    license: text(form, 'license'),
    currency,
    costRate: rate ? toMinor(rate, currency ?? '') : null,
    notes: text(form, 'notes'),
  };
};

const ResourceFields = ({ resource, currency }: { resource?: Resource; currency?: string }) => {
  const { t } = useTranslation('tms');

  const rate =
    resource?.costRate != null && resource.currency
      ? toMajor(resource.costRate, resource.currency)
      : '';

  return (
    <div className="grid grid-cols-2 gap-3">
      <FormSelect
        label={t('Type')}
        name="type"
        options={RESOURCE_TYPES}
        defaultValue={resource?.type ?? 'guide'}
      />
      <FormSelect
        label={t('Status')}
        name="status"
        options={RESOURCE_STATUSES}
        defaultValue={resource?.status ?? 'active'}
      />
      <div className="col-span-2">
        <FormInput label={t('Name')} name="name" required defaultValue={resource?.name} />
      </div>
      <FormInput
        label={t('Seats (vehicles)')}
        name="capacity"
        type="number"
        min={1}
        defaultValue={resource?.capacity ?? ''}
      />
      <FormInput label={t('License')} name="license" defaultValue={resource?.license} />
      <FormInput
        label={t('Skills, separated by commas')}
        name="skills"
        defaultValue={resource?.skills.join(', ')}
      />
      <FormInput
        label={t('Languages, separated by commas')}
        name="languages"
        defaultValue={resource?.languages.join(', ')}
      />
      <FormInput
        label={t('Day rate')}
        name="costRate"
        type="number"
        step="any"
        min={0}
        defaultValue={rate}
      />
      <CurrencyInput
        label={t('Currency')}
        name="currency"
        defaultValue={(resource ? resource.currency : currency) ?? ''}
      />
      <div className="col-span-2">
        <FormTextarea label={t('Notes')} name="notes" rows={3} defaultValue={resource?.notes} />
      </div>
    </div>
  );
};

const ResourceSheet = ({ resource, onClose }: { resource?: Resource; onClose: () => void }) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange([orpc.resources.key()], onClose);
  const create = useMutation(orpc.resources.create.mutationOptions(after));
  const update = useMutation(orpc.resources.update.mutationOptions(after));
  const { error, isPending } = resource ? update : create;
  const currency = useQuery(orpc.settings.get.queryOptions()).data?.defaultCurrency ?? undefined;

  const save = (form: FormData) => {
    if (resource) update.mutate({ id: resource.id, ...fieldsOf(form) });
    else create.mutate(fieldsOf(form));
  };

  return (
    <FormSheet open onClose={onClose} title={resource ? resource.name : t('New resource')}>
      <SaveForm save={save} error={error} pending={isPending}>
        <ResourceFields key={currency} resource={resource} currency={currency} />
      </SaveForm>
    </FormSheet>
  );
};

const COLUMNS: Column<Resource>[] = [
  { header: 'Type', cell: (row) => label(row.type) },
  { header: 'Seats', cell: (row) => row.capacity ?? '' },
  { header: 'Languages', cell: (row) => row.languages.join(', ') },
  { header: 'Skills', cell: (row) => row.skills.join(', ') },
  {
    header: 'Day rate',
    cell: (row) => (row.costRate != null && row.currency ? money(row.costRate, row.currency) : ''),
  },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
];

const nameColumn = (open?: (row: Resource) => void): Column<Resource> => ({
  header: 'Name',
  cell: (row) => (open ? <RowButton onClick={() => open(row)}>{row.name}</RowButton> : row.name),
});

/** Guides, drivers, vehicles and equipment that departures are staffed with. */
export const ResourcesPage = () => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const manage = can('tms.resource.manage');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Resource | 'new' | null>(null);

  const resources = useQuery(
    orpc.resources.list.queryOptions({ input: { search: search || undefined } }),
  );

  return (
    <Page
      icon={IconUsersGroup}
      crumbs={[{ label: t('Resources') }]}
      actions={
        manage && (
          <Button onClick={() => setEditing('new')}>
            <IconPlus />
            {t('New resource')}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-3 p-4">
        <Input
          type="search"
          aria-label={t('Search resources')}
          placeholder={t('Search by name')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="max-w-sm"
        />
        <ErrorText error={resources.error} />
        <DataList
          rows={resources.data ?? []}
          rowKey={(row) => row.id}
          columns={[nameColumn(manage ? setEditing : undefined), ...COLUMNS]}
          empty={
            resources.isPending
              ? t('Loading…')
              : search
                ? t('Nothing matches your search')
                : t('No resources yet')
          }
        />
      </div>
      {editing && (
        <ResourceSheet
          resource={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Page>
  );
};
