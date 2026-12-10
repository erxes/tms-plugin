import { useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { Commitment } from '@/suppliers/CommitmentFields.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure } from '~/lib/api.ts';
import { DEPARTURE, detailPath } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { DraftPayableForm } from './PayableEditor.tsx';

export const CommitmentPayable = ({
  row,
  departure,
}: {
  row: Commitment;
  departure: Departure;
}) => {
  const { can, readOnly } = useAccess();
  const { t } = useTranslation('tms');
  const [drafting, setDrafting] = useState(false);
  const [saved, setSaved] = useState(false);
  const finance = can('tms.cost.view') && can('tms.supplier.contract');
  const manage = finance && can('tms.cost.manage') && !readOnly;

  const payables = useQuery({
    ...orpc.supplierPayables.list.queryOptions({ input: { departureId: departure.id } }),
    enabled: finance,
  });

  const linked = payables.data?.some(
    (item) => item.commitmentId === row.id && item.state !== 'cancelled',
  );

  const eligible =
    manage &&
    row.status === 'confirmed' &&
    Boolean(row.agreedAmount) &&
    row.quantity !== null &&
    (row.confirmedQuantity ?? 0) >= row.quantity;

  const tour = useQuery({
    ...orpc.tours.get.queryOptions({ input: { id: departure.tourId } }),
    enabled: drafting,
  });

  if (!finance) return null;

  if (linked || saved)
    return (
      <Link className="text-sm underline" to={`${detailPath(DEPARTURE)(departure.id)}?tab=costs`}>
        {t('Open supplier payables')}
      </Link>
    );

  if (!eligible || !row.agreedCurrency) return null;

  if (!drafting)
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="self-start"
        onClick={() => setDrafting(true)}
        disabled={!payables.isSuccess}
      >
        {t('Draft supplier payable')}
      </Button>
    );

  if (!tour.data)
    return (
      <p className="text-sm">
        {tour.isError ? t('Could not load the tour currency.') : t('Loading…')}
      </p>
    );

  return (
    <DraftPayableForm
      commitment={row}
      currency={row.agreedCurrency}
      tourCurrency={tour.data.currency}
      close={() => setDrafting(false)}
      done={() => {
        setDrafting(false);
        setSaved(true);
      }}
    />
  );
};
