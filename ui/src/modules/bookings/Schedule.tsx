import { IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import {
  Badge,
  Button,
  DatePicker,
  InputGroup,
  fromAmountInput,
  toAmountInput,
  toIsoDay,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormSheet } from '~/components/FormSheet.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { BookingDetail } from '~/lib/api.ts';
import { day, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

type Due = BookingDetail['schedule'][number] & { next: boolean; installment: number };

interface Row {
  key: string;
  dueDate: string;
  amount: string;
}

const MAX_ROWS = 30;

const LOCKED = new Set(['cancelled', 'completed']);

const DUE_BADGES = {
  paid: { variant: 'success', text: 'Paid' },
  due: { variant: 'warning', text: 'To pay' },
  overdue: { variant: 'destructive', text: 'Overdue' },
  cancelled: { variant: 'secondary', text: 'Cancelled' },
} as const;

const DueBadge = ({ status }: { status: Due['status'] }) => {
  const { t } = useTranslation('tms');
  const badge = DUE_BADGES[status];

  return <Badge variant={badge.variant}>{t(badge.text)}</Badge>;
};

const NextLabel = () => useTranslation('tms').t('Next');

/** The row's name in the member's language, from its kind: the API's `label` is English. */
const DueName = ({ row }: { row: Due }) => {
  const { t } = useTranslation('tms');

  if (row.kind === 'deposit') return t('Deposit');

  if (row.kind === 'balance') return t('Balance');

  return t('Installment {{number}}', { number: row.installment });
};

const columnsOf = (currency: string): Column<Due>[] => [
  {
    header: 'Payment',
    cell: (row) => (
      <span className={row.next ? 'font-semibold' : undefined}>
        <DueName row={row} />
        {row.next && (
          <Badge variant="info" className="ml-2">
            <NextLabel />
          </Badge>
        )}
      </span>
    ),
  },
  { header: 'Due', cell: (row) => day(row.dueDate) },
  { header: 'Amount', cell: (row) => money(row.amount, currency), align: 'end' },
  { header: 'Paid', cell: (row) => money(row.paidAmount, currency), align: 'end' },
  { header: 'Status', cell: (row) => <DueBadge status={row.status} /> },
];

/** The first, the last and those between: the kinds the API reads the edited rows as. */
const kindOf = (index: number, count: number) => {
  if (index === count - 1) return 'balance' as const;

  return index === 0 ? ('deposit' as const) : ('installment' as const);
};

const dayOf = (value: string) => (value ? new Date(`${value}T00:00:00`) : undefined);

const RowFields = ({
  row,
  currency,
  removable,
  onChange,
  onRemove,
}: {
  row: Row;
  currency: string;
  removable: boolean;
  onChange: (fields: Partial<Row>) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex items-center gap-2">
      <DatePicker
        placeholder="YYYY/MM/DD"
        clearLabel={t('Clear')}
        value={dayOf(row.dueDate)}
        defaultMonth={dayOf(row.dueDate)}
        onChange={(date) => onChange({ dueDate: date instanceof Date ? toIsoDay(date) : '' })}
      />
      <InputGroup className="w-44">
        <InputGroup.Input
          aria-label={t('Amount')}
          inputMode="decimal"
          autoComplete="off"
          value={row.amount}
          onChange={(event) => onChange({ amount: event.target.value })}
        />
        <InputGroup.Addon align="end">{currency}</InputGroup.Addon>
      </InputGroup>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('Remove')}
        disabled={!removable}
        onClick={onRemove}
      >
        <IconTrash />
      </Button>
    </div>
  );
};

const useScheduleDraft = (booking: BookingDetail, onClose: () => void) => {
  const { currency } = booking;

  const [rows, setRows] = useState<Row[]>(() =>
    booking.schedule.map((row) => ({
      key: row.id,
      dueDate: row.dueDate,
      amount: toAmountInput(row.amount, currency),
    })),
  );

  const save = useMutation(
    orpc.bookings.setSchedule.mutationOptions(useAfterChange([orpc.bookings.key()], onClose)),
  );

  const amounts = rows.map((row) => fromAmountInput(row.amount || '0', currency));
  const sum = amounts.reduce((total, amount) => total + amount, 0);

  const submit = () =>
    save.mutate({
      id: booking.id,
      rows: rows.map((row, index) => ({
        kind: kindOf(index, rows.length),
        dueDate: row.dueDate,
        amount: amounts[index] ?? 0,
      })),
    });

  return { rows, setRows, save, sum, submit };
};

const ScheduleEditor = ({ booking, onClose }: { booking: BookingDetail; onClose: () => void }) => {
  const { t } = useTranslation('tms');
  const { currency } = booking;
  const { rows, setRows, save, sum, submit } = useScheduleDraft(booking, onClose);
  const balanced = sum === booking.totalAmount;

  return (
    <FormSheet title={t('Edit the payment schedule')} onClose={onClose}>
      <div className="flex flex-col gap-3 overflow-y-auto p-3">
        {rows.map((row) => (
          <RowFields
            key={row.key}
            row={row}
            currency={currency}
            removable={rows.length > 1}
            onChange={(fields) =>
              setRows(
                rows.map((other) => (other.key === row.key ? { ...other, ...fields } : other)),
              )
            }
            onRemove={() => setRows(rows.filter((other) => other.key !== row.key))}
          />
        ))}
        <Button
          type="button"
          variant="outline"
          className="self-start"
          disabled={rows.length >= MAX_ROWS}
          onClick={() => setRows([...rows, { key: crypto.randomUUID(), dueDate: '', amount: '' }])}
        >
          <IconPlus />
          {t('Add a payment')}
        </Button>
        <p className={balanced ? 'text-sm' : 'text-sm text-destructive'}>
          {t('{{sum}} of the {{total}} total', {
            sum: money(sum, currency),
            total: money(booking.totalAmount, currency),
          })}
        </p>
        <ErrorText error={save.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            type="button"
            disabled={save.isPending || !balanced || rows.some((row) => !row.dueDate)}
            onClick={submit}
          >
            {t('Save')}
          </Button>
        </div>
      </div>
    </FormSheet>
  );
};

/** When each part of the booking is due, how much of it is paid, and the next one to pay. */
export const Schedule = ({ booking }: { booking: BookingDetail }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [editing, setEditing] = useState(false);
  const next = booking.schedule.find((row) => row.status === 'due' || row.status === 'overdue');

  const rows = booking.schedule.map((row, index) => ({
    ...row,
    next: row === next,
    installment: booking.schedule.slice(0, index + 1).filter((each) => each.kind === 'installment')
      .length,
  }));

  return (
    <Section
      title={t('Payment schedule')}
      actions={
        can('tms.payment.manage') &&
        !LOCKED.has(booking.status) &&
        booking.schedule.length > 0 && (
          <Button variant="outline" onClick={() => setEditing(true)}>
            {t('Edit schedule')}
          </Button>
        )
      }
    >
      <DataList
        rows={rows}
        rowKey={(row) => row.id}
        columns={columnsOf(booking.currency)}
        empty={t('Nothing to pay')}
      />
      {editing && <ScheduleEditor booking={booking} onClose={() => setEditing(false)} />}
    </Section>
  );
};
