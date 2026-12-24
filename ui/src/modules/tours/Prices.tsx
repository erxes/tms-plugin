import { useQuery } from '@tanstack/react-query';
import { IconPlus } from '@tabler/icons-react';
import { Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Column, DataList, usedColumns } from '~/components/DataList.tsx';
import { Section } from '~/components/Page.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import { RecordRowMenu } from '~/components/RecordRowMenu.tsx';
import { useChannelNames } from '@/channels/ChannelSelect.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { day, money } from '~/lib/format.ts';
import { PRICE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { departureOf, pricedFor, type Rule } from './price.ts';

const validity = (rule: Rule) =>
  rule.validFrom || rule.validUntil
    ? `${rule.validFrom ? day(rule.validFrom) : '…'} – ${rule.validUntil ? day(rule.validUntil) : '…'}`
    : '';

const columnsOf = (tour: Tour, channels: Map<string, string>): Column<Rule>[] => [
  {
    header: 'Passenger',
    cell: (row) => (
      <RecordLink contentType={PRICE} contentId={row.id}>
        {pricedFor(tour, row)}
      </RecordLink>
    ),
  },
  { header: 'Price', cell: (row) => money(row.amount, tour.currency), align: 'end' },
  {
    header: 'Single room',
    cell: (row) => (row.singleSupplement ? money(row.singleSupplement, tour.currency) : ''),
    align: 'end',
  },
  { header: 'From group of', cell: (row) => (row.minPassengers > 1 ? row.minPassengers : '') },
  { header: 'Valid', cell: validity },
  { header: 'Departure only', cell: departureOf },
  {
    header: 'Channel only',
    cell: (row) => (row.channelId ? (channels.get(row.channelId) ?? '✓') : ''),
  },
  { header: 'Label', cell: (row) => row.label },
];

/**
 * Price rules. A channel's own rule wins, then a departure's, then a dated
 * (seasonal) one, then the rule for the largest group size the booking reaches.
 */
export const Prices = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { openNew } = useOpenRecord();
  const rules = useQuery(orpc.prices.list.queryOptions({ input: { tourId: tour.id } }));
  const channels = useChannelNames();

  if (tour.pricingMode === 'on_request') {
    return (
      <Section title={t('Prices')}>
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
          {t('Priced on request: each enquiry gets its own quote, so this tour has no price list.')}
        </p>
      </Section>
    );
  }

  return (
    <Section
      title={t('Prices')}
      actions={
        can('tms.price.manage') && (
          <Button variant="outline" onClick={() => openNew(PRICE, { tourId: tour.id })}>
            <IconPlus />
            {t('New price')}
          </Button>
        )
      }
    >
      <DataList
        rows={rules.data ?? []}
        rowKey={(row) => row.id}
        renderMenu={(row) => <RecordRowMenu recordType={PRICE} id={row.id} />}
        columns={usedColumns(columnsOf(tour, channels), rules.data ?? [])}
        pending={rules.isPending}
        error={rules.error}
        empty={t('No prices yet')}
      />
    </Section>
  );
};
