import { IconMail, IconNotes, IconPhone, IconPlus, IconUser, IconUsers } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PanelSection, useConfirm, useOpenRecord } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ContactName } from '~/components/ContactName.tsx';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormGroup, FormInput, FormTextarea } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure, Outputs } from '~/lib/api.ts';
import { int, text } from '~/lib/form.ts';
import { dateTime } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { BOOKING } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Entry = Outputs['waitlist']['list'][number];

const keys = [orpc.waitlist.key(), orpc.departures.key(), orpc.holds.key(), orpc.bookings.key()];

const JoinForm = ({ departure, onClose }: { departure: Departure; onClose: () => void }) => {
  const { t } = useTranslation('tms');
  const add = useMutation(orpc.waitlist.add.mutationOptions(useAfterChange(keys, onClose)));

  const save = (form: FormData) =>
    add.mutate({
      departureId: departure.id,
      contactName: text(form, 'contactName'),
      contactPhone: text(form, 'contactPhone'),
      contactEmail: text(form, 'contactEmail'),
      seats: int(form, 'seats') || 1,
      note: text(form, 'note'),
    });

  return (
    <PanelSection title={t('Add to waitlist')}>
      <SaveForm
        save={save}
        error={add.error}
        pending={add.isPending}
        submit={t('Add to waitlist')}
        onCancel={onClose}
      >
        <FormInput label={t('Traveller')} icon={IconUser} name="contactName" required />
        <FormInput label={t('Phone')} icon={IconPhone} name="contactPhone" type="tel" />
        <FormInput label={t('Email')} icon={IconMail} name="contactEmail" type="email" />
        <FormInput
          label={t('Seats')}
          icon={IconUsers}
          name="seats"
          type="number"
          min={1}
          max={500}
          defaultValue={1}
        />
        <FormTextarea label={t('Note')} icon={IconNotes} name="note" rows={2} />
      </SaveForm>
    </PanelSection>
  );
};

/** Books an offer: the waiting traveller takes the first seat, the form names the others. */
const ConvertForm = ({ entry, onClose }: { entry: Entry; onClose: () => void }) => {
  const { t } = useTranslation('tms');
  const { open } = useOpenRecord();

  const convert = useMutation(
    orpc.waitlist.convert.mutationOptions(
      useAfterChange(keys, (booking: { id: string }) => {
        onClose();
        open({ contentType: BOOKING, contentId: booking.id });
      }),
    ),
  );

  const others = Array.from({ length: entry.seats - 1 }, (_, index) => index + 2);

  const save = (form: FormData) =>
    convert.mutate({
      id: entry.id,
      passengers: [
        { customerId: entry.customerId },
        ...others.map((number) => ({
          firstName: text(form, `firstName-${number}`),
          lastName: text(form, `lastName-${number}`),
        })),
      ],
    });

  return (
    <PanelSection title={t('Book the offer')}>
      <SaveForm
        save={save}
        error={convert.error}
        pending={convert.isPending}
        submit={t('Create booking')}
        onCancel={onClose}
      >
        <p className="text-sm text-muted-foreground">
          {t('The waiting traveller is the first passenger.')}
        </p>
        {others.map((number) => (
          <FormGroup key={number} title={t('Passenger {{n}}', { n: number })}>
            <FormInput
              label={t('First name')}
              icon={IconUser}
              name={`firstName-${number}`}
              required
            />
            <FormInput label={t('Last name')} icon={IconUser} name={`lastName-${number}`} />
          </FormGroup>
        ))}
      </SaveForm>
    </PanelSection>
  );
};

const EntryActions = ({ entry, onConvert }: { entry: Entry; onConvert: () => void }) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const offer = useMutation(orpc.waitlist.offer.mutationOptions(useAfterChange(keys)));
  const remove = useMutation(orpc.waitlist.remove.mutationOptions(useAfterChange(keys)));
  const pending = offer.isPending || remove.isPending;

  const askRemove = () =>
    void confirm({
      message: t('Take this traveller off the waitlist?'),
      options: {
        description:
          entry.status === 'offered' ? t('The seats held for the offer go back on sale.') : '',
        okLabel: t('Remove'),
        variants: { ok: 'destructive' },
      },
    }).then(() => remove.mutate({ id: entry.id }));

  return (
    <div className="flex gap-1">
      {entry.status === 'waiting' && (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => offer.mutate({ id: entry.id })}
        >
          {t('Offer seats')}
        </Button>
      )}
      {entry.status === 'offered' && (
        <Button size="sm" variant="outline" disabled={pending} onClick={onConvert}>
          {t('Book')}
        </Button>
      )}
      <Button size="sm" variant="ghost" disabled={pending} onClick={askRemove}>
        {t('Remove')}
      </Button>
    </div>
  );
};

const columnsOf = (manage: boolean, convert: (entry: Entry) => void): Column<Entry>[] => [
  { header: 'Place', cell: (row) => row.position ?? '' },
  {
    header: 'Traveller',
    cell: (row) => <ContactName kind="customer" id={row.customerId} name="" />,
  },
  { header: 'Seats', cell: (row) => row.seats, align: 'end' },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
  {
    header: 'Offer until',
    cell: (row) =>
      row.status === 'offered' && row.offerExpiresAt ? dateTime(row.offerExpiresAt) : '',
  },
  { header: 'Note', cell: (row) => row.note },
  ...(manage
    ? [
        {
          header: 'Actions',
          cell: (row: Entry) =>
            row.position !== null && <EntryActions entry={row} onConvert={() => convert(row)} />,
        },
      ]
    : []),
];

/**
 * Travellers waiting for seats on a full departure, in the order they joined. Freed seats go to
 * the first ones they fit, held for the offer window; staff can offer by hand too.
 */
export const Waitlist = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const [form, setForm] = useState<'join' | Entry | null>(null);

  const entries = useQuery(
    orpc.waitlist.list.queryOptions({ input: { departureId: departure.id } }),
  );

  const manage = can('tms.booking.manage') && !readOnly;
  const close = () => setForm(null);

  if (form === 'join') return <JoinForm departure={departure} onClose={close} />;

  if (form) return <ConvertForm entry={form} onClose={close} />;

  return (
    <Section
      title={t('Waitlist')}
      actions={
        manage &&
        departure.status === 'open' && (
          <Button variant="outline" onClick={() => setForm('join')}>
            <IconPlus />
            {t('Add to waitlist')}
          </Button>
        )
      }
    >
      <DataList
        rows={entries.data ?? []}
        rowKey={(row) => row.id}
        columns={columnsOf(manage, setForm)}
        pending={entries.isPending}
        error={entries.error}
        empty={t('Nobody is waiting')}
      />
    </Section>
  );
};
