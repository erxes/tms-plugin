import {
  IconCalendar,
  IconEyeOff,
  IconHash,
  IconPencil,
  IconPercentage,
  IconPlus,
  IconTrash,
  IconUsers,
  IconWorldUpload,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormSheet } from '~/components/FormSheet.tsx';
import { FormGroup, FormInput } from '~/components/Forms.tsx';
import { RowMenu } from '~/components/RowMenu.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { DeparturePicker, TourPicker } from '~/components/RecordPickers.tsx';
import { Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Channel, Listing } from '~/lib/api.ts';
import { optional, optionalInt, optionalNumber, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

const ALL_DEPARTURES = 'all';

const COLUMNS: Column<Listing>[] = [
  { header: 'Tour', cell: (row) => row.tourName },
  { header: 'Departure', cell: (row) => row.departureCode ?? '' },
  { header: 'Seats', cell: (row) => row.allocation ?? '', align: 'end' },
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

const ListingMenu = ({ listing, onEdit }: { listing: Listing; onEdit: () => void }) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange([orpc.listings.key()]);
  const save = useMutation(orpc.listings.save.mutationOptions(after));
  const remove = useMutation(orpc.listings.remove.mutationOptions(after));
  const { tourName, departureCode, id, createdAt, updatedAt, ...fields } = listing;

  return (
    <RowMenu
      items={[
        { label: t('Edit'), icon: IconPencil, shown: true, run: onEdit },
        {
          label: listing.published ? t('Unpublish') : t('Publish'),
          icon: listing.published ? IconEyeOff : IconWorldUpload,
          shown: true,
          run: () => save.mutate({ ...fields, published: !listing.published }),
        },
        {
          label: t('Remove'),
          icon: IconTrash,
          shown: true,
          run: () => remove.mutate({ id }),
          destructive: true,
        },
      ]}
    />
  );
};

const DepartureChoice = ({ tourId }: { tourId: string }) => {
  const { t } = useTranslation('tms');

  return (
    <DeparturePicker
      key={tourId}
      name="departureId"
      filter={{ tourId }}
      none={{ value: ALL_DEPARTURES, label: t('Every departure') }}
    />
  );
};

const SellingFields = ({ channel, listing }: { channel: Channel; listing?: Listing }) => {
  const { t } = useTranslation('tms');

  return (
    <FormGroup title={t('Selling')}>
      <FormInput
        icon={IconUsers}
        label={t('Seats')}
        name="allocation"
        type="number"
        min={0}
        placeholder={t('No limit')}
        defaultValue={listing?.allocation ?? ''}
      />
      <FormInput
        icon={IconCalendar}
        label={t('Stops selling')}
        name="cutoffDays"
        placeholder={t('Days before')}
        type="number"
        min={0}
        defaultValue={listing?.cutoffDays ?? ''}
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
        defaultValue={listing?.commissionPercent ?? ''}
      />
      <FormInput
        icon={IconHash}
        label={t('External id')}
        hint={t('The channel’s own id for this tour.')}
        name="externalProductId"
        defaultValue={listing?.externalProductId ?? ''}
      />
    </FormGroup>
  );
};

/** Lists a tour or a departure on the channel, or changes the terms one is listed on. */
const ListingForm = ({
  channel,
  listing,
  onDone,
}: {
  channel: Channel;
  listing?: Listing;
  onDone: () => void;
}) => {
  const { t } = useTranslation('tms');
  const [tourId, setTourId] = useState('');

  const save = useMutation(
    orpc.listings.save.mutationOptions(useAfterChange([orpc.listings.key()], onDone)),
  );

  const targetOf = (form: FormData) => {
    if (listing) {
      return {
        tourId: listing.tourId,
        departureId: listing.departureId,
        published: listing.published,
      };
    }

    const departureId = text(form, 'departureId');

    return {
      tourId: text(form, 'tourId'),
      departureId: departureId && departureId !== ALL_DEPARTURES ? departureId : null,
    };
  };

  return (
    <FormSheet
      title={listing ? t('Edit') : t('New listing')}
      description={listing && [listing.tourName, listing.departureCode].filter(Boolean).join(' · ')}
      onClose={onDone}
    >
      <SaveForm
        save={(form) =>
          save.mutate({
            channelId: channel.id,
            ...targetOf(form),
            allocation: optionalInt(form, 'allocation'),
            cutoffDays: optionalInt(form, 'cutoffDays'),
            commissionPercent: optionalNumber(form, 'commissionPercent'),
            externalProductId: optional(form, 'externalProductId'),
          })
        }
        error={save.error}
        pending={save.isPending}
        submit={listing ? t('Save') : t('List it')}
        onCancel={onDone}
      >
        {!listing && (
          <FormGroup title={t('Basic information')}>
            <TourPicker name="tourId" required onChange={(choice) => setTourId(choice?.id ?? '')} />
            {tourId && <DepartureChoice tourId={tourId} />}
          </FormGroup>
        )}
        <SellingFields channel={channel} listing={listing} />
      </SaveForm>
    </FormSheet>
  );
};

export const Listings = ({ channel }: { channel: Channel }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const publish = can('tms.channel.publish');
  const listings = useQuery(orpc.listings.list.queryOptions({ input: { channelId: channel.id } }));
  const [form, setForm] = useState<Listing | 'new' | null>(null);

  return (
    <Section
      title={t('What it sells')}
      actions={
        publish && (
          <Button variant="outline" onClick={() => setForm('new')}>
            <IconPlus />
            {t('New listing')}
          </Button>
        )
      }
    >
      <DataList
        rows={listings.data ?? []}
        rowKey={(row) => row.id}
        renderMenu={
          publish ? (row) => <ListingMenu listing={row} onEdit={() => setForm(row)} /> : undefined
        }
        columns={COLUMNS}
        pending={listings.isPending}
        error={listings.error}
        empty={t('Nothing is listed for this channel yet')}
      />
      {form && (
        <ListingForm
          channel={channel}
          listing={form === 'new' ? undefined : form}
          onDone={() => setForm(null)}
        />
      )}
    </Section>
  );
};
