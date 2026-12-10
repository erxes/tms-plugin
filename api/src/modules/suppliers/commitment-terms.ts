import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import type { CommitmentTerms } from '#/db/schema/commitments.ts';
import { suppliers, supplierServices } from '#/db/schema/operations.ts';
import { changedFields } from '#/db/outbox.ts';
import { conflict, found, refuse } from '../shared.ts';
import type { DepartureRow } from '../departures/capacity.ts';
import type { ChangeCommitment, CommitmentFields, CommitmentRow } from './commitment-model.ts';

type Window = Pick<CommitmentTerms, 'startDate' | 'endDate' | 'startTime' | 'endTime'>;

export const startOfService = (row: Window) => `${row.startDate}T${row.startTime ?? '00:00'}`;
export const endOfService = (row: Window) => `${row.endDate}T${row.endTime ?? '24:00'}`;

export const withinDeparture = (
  terms: Pick<Window, 'startDate' | 'endDate'>,
  departure: Pick<DepartureRow, 'startDate' | 'endDate'>,
) => terms.startDate >= departure.startDate && terms.endDate <= departure.endDate;

const checkTerms = async (
  tx: Tx,
  terms: Pick<
    CommitmentTerms,
    | keyof Window
    | 'supplierId'
    | 'serviceId'
    | 'confirmBy'
    | 'cancelBy'
    | 'agreedAmount'
    | 'agreedCurrency'
  >,
  departure: DepartureRow,
  contacting: boolean,
) => {
  if (!withinDeparture(terms, departure))
    throw conflict('Supplier service dates must fall within the departure.');

  if (
    (terms.startTime == null) !== (terms.endTime == null) ||
    startOfService(terms) >= endOfService(terms)
  )
    throw refuse('BAD_REQUEST', 'Enter both service times and end the service after it starts.');

  if (
    (terms.confirmBy && terms.confirmBy > terms.startDate) ||
    (terms.cancelBy && terms.cancelBy > terms.endDate)
  )
    throw refuse('BAD_REQUEST', 'A supplier deadline falls after its service.');

  if ((terms.agreedAmount == null) !== (terms.agreedCurrency == null))
    throw refuse('BAD_REQUEST', 'Enter both the agreed amount and its currency.');

  if (!terms.supplierId) {
    if (contacting || terms.serviceId) throw conflict('Select a supplier for this service.');

    return;
  }

  const supplier = found(
    (
      await tx
        .select({ status: suppliers.status })
        .from(suppliers)
        .where(eq(suppliers.id, terms.supplierId))
    )[0],
    'No such supplier',
  );

  if (contacting && supplier.status !== 'approved')
    throw conflict('Approve the supplier before requesting or confirming a service.');

  if (terms.serviceId) {
    const service = found(
      (
        await tx
          .select({ active: supplierServices.active })
          .from(supplierServices)
          .where(
            and(
              eq(supplierServices.id, terms.serviceId),
              eq(supplierServices.supplierId, terms.supplierId),
            ),
          )
      )[0],
      'No such service for this supplier',
    );

    if (contacting && !service.active) throw conflict('Select an active supplier service.');
  }
};

export const validateNewTerms = (
  tx: Tx,
  input: z.infer<typeof CommitmentFields>,
  departure: DepartureRow,
) =>
  checkTerms(
    tx,
    {
      ...input,
      startTime: input.startTime ?? null,
      endTime: input.endTime ?? null,
      supplierId: input.supplierId ?? null,
      serviceId: input.serviceId ?? null,
      confirmBy: input.confirmBy ?? null,
      cancelBy: input.cancelBy ?? null,
      agreedAmount: input.agreedAmount ?? null,
      agreedCurrency: input.agreedCurrency ?? null,
    },
    departure,
    false,
  );

const resetConfirmation = { confirmedQuantity: null, reference: '', evidenceFileId: null };

const SERVICE_TERMS: (keyof CommitmentTerms)[] = [
  'title',
  'category',
  'supplierId',
  'serviceId',
  'unit',
  'quantity',
  'startDate',
  'endDate',
  'startTime',
  'endTime',
];

const PRICE_TERMS = ['agreedAmount', 'agreedCurrency'];

type Change = z.infer<typeof ChangeCommitment>;

const updatesForEdit = async (
  tx: Tx,
  current: CommitmentRow,
  fields: Extract<Change, { action: 'edit' }>['fields'],
  departure: DepartureRow,
): Promise<Partial<CommitmentTerms>> => {
  const changes = changedFields(current, fields);
  const terminal = current.status === 'cancelled';

  if (terminal && changes.some((key) => key !== 'required' && key !== 'notes'))
    throw conflict(
      'A cancelled commitment only allows changes to its readiness requirement or notes.',
    );

  if (!terminal) await checkTerms(tx, { ...current, ...fields }, departure, false);

  const serviceChanged = SERVICE_TERMS.some((key) => changes.includes(key));
  const priceChanged = PRICE_TERMS.some((key) => changes.includes(key));

  const terms =
    serviceChanged && !priceChanged
      ? { ...fields, agreedAmount: null, agreedCurrency: null }
      : fields;

  if (
    (serviceChanged || priceChanged || changes.includes('cancelBy')) &&
    (current.status === 'confirmed' || current.status === 'requested')
  )
    return { ...terms, ...resetConfirmation, status: 'reconfirmation_required' };

  return terms;
};

export const commitmentChange = async (
  tx: Tx,
  current: CommitmentRow,
  input: Change,
  departure: DepartureRow,
): Promise<Partial<CommitmentTerms>> => {
  if (input.action === 'edit') return updatesForEdit(tx, current, input.fields, departure);

  if (current.status === 'cancelled')
    throw conflict('This supplier commitment has been cancelled.');

  if (input.action === 'cancel') return { status: 'cancelled', confirmedQuantity: null };

  if (input.action === 'reject') {
    if (current.status !== 'requested' && current.status !== 'reconfirmation_required')
      throw conflict('Record a supplier request before marking it unavailable.');

    return { status: 'rejected', ...resetConfirmation };
  }

  if (input.action === 'request') {
    if (current.status === 'requested')
      throw conflict('This supplier request is already outstanding.');

    await checkTerms(tx, current, departure, true);

    if (!current.quantity)
      throw conflict('Enter the required quantity before requesting the service.');

    return { status: 'requested', ...resetConfirmation };
  }

  if (current.status !== 'requested' && current.status !== 'reconfirmation_required')
    throw conflict('Record a supplier request before confirming it.');

  const { action, ...fields } = input;

  await checkTerms(tx, { ...current, ...fields }, departure, true);

  if (!current.quantity)
    throw conflict('Enter the required quantity before confirming the service.');

  return { ...fields, status: 'confirmed' };
};
