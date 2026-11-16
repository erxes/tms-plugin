import {
  IconCalendar,
  IconCalendarEvent,
  IconMap2,
  IconPercentage,
  IconHash,
  IconPlus,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormInput, FormSelect, SaveForm } from '~/components/Forms.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Channel, Listing } from '~/lib/api.ts';
import { optional, optionalInt, optionalNumber, text } from '~/lib/form.ts';
import { day } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

const ALL_DEPARTURES = 'all';

const COLUMNS: Column<Listing>[] = [
  { header: 'Tour', cell: (row) => row.tourName },
  { header: 'Departure', cell: (row) => row.departureCode ?? '' },
  { header: 'Seats', cell: (row) => row.allocation ?? '' },
  { header: 'Stops (days before)', cell: (row) => row.cutoffDays ?? '' },
  {
    header: 'Commission',
    cell: (row) => (row.commissionPercent === null ? '' : `${row.commissionPercent}%`),
  },
  { header: 'Their id', cell: (row) => row.externalProductId ?? '' },
  {
    header: 'Status',
    cell: (row) => <StatusBadge status={row.published ? 'published' : 'draft'} />,
  },
];

const ListingActions = ({ listing }: { listing: Listing }) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange([orpc.listings.key()]);
  const save = useMutation(orpc.listings.save.mutationOptions(after));
  const remove = useMutation(orpc.listings.remove.mutationOptions(after));
  const { tourName, departureCode, id, createdAt, updatedAt, ...fields } = listing;

  return (
    <div className="flex gap-1">
      <Button
        size="sm"
        variant="ghost"
        disabled={save.isPending}
        onClick={() => save.mutate({ ...fields, published: !listing.published })}
      >
        {listing.published ? t('Unpublish') : t('Publish')}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={remove.isPending}
        onClick={() => remove.mutate({ id })}
      >
        {t('Remove')}
      </Button>
    </div>
  );
};

const ACTIONS: Column<Listing> = {
  header: 'Actions',
  cell: (row) => <ListingActions listing={row} />,
};

const DepartureChoice = ({ tourId }: { tourId: string }) => {
  const { t } = useTranslation('tms');

  const departures = useQuery(
    orpc.departures.list.queryOptions({ input: { tourId, limit: 200 }, enabled: Boolean(tourId) }),
  );

  const rows = departures.data?.items ?? [];

  return (
    <FormSelect
      icon={IconCalendarEvent}
      key={tourId}
      label={t('Departure')}
      name="departureId"
      defaultValue={ALL_DEPARTURES}
      options={[ALL_DEPARTURES, ...rows.map((row) => row.id)]}
      names={{
        [ALL_DEPARTURES]: t('Every departure'),
        ...Object.fromEntries(rows.map((row) => [row.id, `${row.code} · ${day(row.startDate)}`])),
      }}
    />
  );
};

const NewListing = ({ channel, onDone }: { channel: Channel; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const [tourId, setTourId] = useState('');
  const tours = useQuery(orpc.tours.list.queryOptions({ input: { limit: 200 } }));
  const rows = tours.data?.items ?? [];

  const save = useMutation(
    orpc.listings.save.mutationOptions(useAfterChange([orpc.listings.key()], onDone)),
  );

  const submit = (form: FormData) => {
    const departureId = text(form, 'departureId');

    save.mutate({
      channelId: channel.id,
      tourId: text(form, 'tourId'),
      departureId: departureId && departureId !== ALL_DEPARTURES ? departureId : null,
      allocation: optionalInt(form, 'allocation'),
      cutoffDays: optionalInt(form, 'cutoffDays'),
      commissionPercent: optionalNumber(form, 'commissionPercent'),
      externalProductId: optional(form, 'externalProductId'),
    });
  };

  return (
    <PanelSection title={t('New listing')}>
      <SaveForm
        save={submit}
        error={save.error}
        pending={save.isPending}
        submit={t('List it')}
        onCancel={onDone}
      >
        <FormSelect
          icon={IconMap2}
          label={t('Tour')}
          name="tourId"
          required
          onChange={setTourId}
          options={rows.map((row) => row.id)}
          names={Object.fromEntries(rows.map((row) => [row.id, `${row.code} · ${row.name}`]))}
        />
        <DepartureChoice tourId={tourId} />
        <FormInput
          icon={IconUsers}
          label={t('Seats')}
          name="allocation"
          type="number"
          min={0}
          placeholder={t('No limit')}
        />
        <FormInput
          icon={IconCalendar}
          label={t('Stops selling')}
          name="cutoffDays"
          placeholder={t('Days before')}
          type="number"
          min={0}
        />
        <FormInput
          icon={IconPercentage}
          label={t('Commission')}
          name="commissionPercent"
          type="number"
          step="0.01"
          min={0}
          max={100}
          placeholder={`${channel.commissionPercent}%`}
        />
        <FormInput
          icon={IconHash}
          label={t('External id')}
          hint={t('The channel’s own id for this tour.')}
          name="externalProductId"
        />
      </SaveForm>
    </PanelSection>
  );
};

export const Listings = ({ channel }: { channel: Channel }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const publish = can('tms.channel.publish');
  const listings = useQuery(orpc.listings.list.queryOptions({ input: { channelId: channel.id } }));
  const [adding, setAdding] = useState(false);

  if (adding) return <NewListing channel={channel} onDone={() => setAdding(false)} />;

  return (
    <Section
      title={t('What it sells')}
      actions={
        publish && (
          <Button variant="outline" onClick={() => setAdding(true)}>
            <IconPlus />
            {t('New listing')}
          </Button>
        )
      }
    >
      <ErrorText error={listings.error} />
      <DataList
        rows={listings.data ?? []}
        rowKey={(row) => row.id}
        columns={publish ? [...COLUMNS, ACTIONS] : COLUMNS}
        empty={listings.isPending ? t('Loading…') : t('Nothing is listed for this channel yet')}
      />
    </Section>
  );
};
