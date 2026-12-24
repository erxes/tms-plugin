import { IconFileInvoice } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { Commitment } from '@/suppliers/CommitmentFields.tsx';
import { FormSheet } from '~/components/FormSheet.tsx';
import type { MenuItem } from '~/components/MoreMenu.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure } from '~/lib/api.ts';
import { DEPARTURE, detailPath } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { DraftPayableForm } from './PayableEditor.tsx';

/** A payable drafted from a confirmed commitment: its item in the commitment's menu, and its form. */
export const usePayableDraft = (row: Commitment, departure?: Departure) => {
  const { can, readOnly } = useAccess();
  const { t } = useTranslation('tms');
  const [drafting, setDrafting] = useState(false);
  const [saved, setSaved] = useState(false);

  const finance = departure !== undefined && can('tms.cost.view') && can('tms.supplier.contract');

  const manage = finance && can('tms.cost.manage') && !readOnly;

  const payables = useQuery({
    ...orpc.supplierPayables.list.queryOptions({ input: { departureId: row.departureId } }),
    enabled: finance,
  });

  const linked =
    saved ||
    payables.data?.some((item) => item.commitmentId === row.id && item.state !== 'cancelled');

  const eligible =
    manage &&
    row.status === 'confirmed' &&
    Boolean(row.agreedAmount) &&
    Boolean(row.agreedCurrency) &&
    row.quantity !== null &&
    (row.confirmedQuantity ?? 0) >= row.quantity;

  const item: MenuItem = {
    label: t('Draft supplier payable'),
    icon: IconFileInvoice,
    shown: eligible && linked === false,
    run: () => setDrafting(true),
  };

  return {
    item,
    linked: finance && linked === true,
    drafting: drafting && eligible && linked === false,
    close: () => setDrafting(false),
    done: () => {
      setDrafting(false);
      setSaved(true);
    },
  };
};

export const CommitmentPayable = ({
  row,
  departure,
  draft: { linked, drafting, close, done },
}: {
  row: Commitment;
  departure: Departure;
  draft: ReturnType<typeof usePayableDraft>;
}) => {
  const { t } = useTranslation('tms');

  const tour = useQuery({
    ...orpc.tours.get.queryOptions({ input: { id: departure.tourId } }),
    enabled: drafting,
  });

  if (linked)
    return (
      <Link className="text-sm underline" to={`${detailPath(DEPARTURE)(departure.id)}?tab=costs`}>
        {t('Open supplier payables')}
      </Link>
    );

  if (!drafting || !row.agreedCurrency) return null;

  return (
    <FormSheet title={t('Draft supplier payable')} description={row.title} onClose={close}>
      {tour.data ? (
        <DraftPayableForm
          commitment={row}
          currency={row.agreedCurrency}
          tourCurrency={tour.data.currency}
          close={close}
          done={done}
        />
      ) : (
        <p className="p-3 text-sm">
          {tour.isError ? t('Could not load the tour currency.') : t('Loading…')}
        </p>
      )}
    </FormSheet>
  );
};
