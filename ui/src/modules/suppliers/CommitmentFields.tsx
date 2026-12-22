import {
  IconAlertCircle,
  IconCalendar,
  IconCategory,
  IconClock,
  IconCoins,
  IconNotes,
  IconReceipt,
  IconTool,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { amountStep, fromAmountInput, toAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MoreFields, OptionalSection } from '~/components/OptionalSection.tsx';
import { FormCheck } from '~/components/CheckFields.tsx';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { FormGroup, FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import { SupplierPicker } from '~/components/RecordPickers.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure, Outputs } from '~/lib/api.ts';
import { checked, optional, optionalNumber, text } from '~/lib/form.ts';
import { COST_CATEGORIES, oneOf, SERVICE_UNITS } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

export type Commitment = Outputs['supplierCommitments']['list']['items'][number];

const useAgreedPrice = () => {
  const { can } = useAccess();

  return can('tms.supplier.contract') && can('tms.cost.view');
};

export const priceInput = (form: FormData) => {
  if (!form.has('agreedAmount')) return {};

  const amount = optional(form, 'agreedAmount');
  const currency = optional(form, 'currency');

  return {
    agreedAmount: amount && currency ? fromAmountInput(amount, currency) : null,
    agreedCurrency: amount ? (currency ?? '') : null,
  };
};

export const readCommitment = (form: FormData) => ({
  title: text(form, 'title'),
  supplierId: optional(form, 'supplierId'),
  serviceId: optional(form, 'serviceId'),
  category: oneOf(COST_CATEGORIES, text(form, 'category')) ?? 'other',
  unit: oneOf(SERVICE_UNITS, text(form, 'unit')) ?? 'per_group',
  quantity: optionalNumber(form, 'quantity'),
  required: checked(form, 'required'),
  startDate: text(form, 'startDate'),
  endDate: text(form, 'endDate'),
  startTime: optional(form, 'startTime'),
  endTime: optional(form, 'endTime'),
  confirmBy: optional(form, 'confirmBy'),
  cancelBy: optional(form, 'cancelBy'),
  notes: text(form, 'notes'),
  ...priceInput(form),
});

export const AgreedPrice = ({ row }: { row?: Commitment }) => {
  const { t } = useTranslation('tms');
  const finance = useAgreedPrice();
  const [currency, setCurrency] = useState(row?.agreedCurrency ?? '');

  if (!finance) return null;

  const value =
    row?.agreedAmount != null && row.agreedCurrency
      ? toAmountInput(row.agreedAmount, row.agreedCurrency)
      : '';

  return (
    <>
      <FormInput
        icon={IconCoins}
        label={t('Agreed total')}
        name="agreedAmount"
        type="number"
        min={0}
        step={currency ? amountStep(currency) : 'any'}
        defaultValue={value}
        hint={t('Recorded for reference. Departure costing is managed in Costs.')}
      />
      <CurrencySelect defaultValue={row?.agreedCurrency} onChange={setCurrency} />
    </>
  );
};

export const CancellationDeadline = ({ row }: { row?: Commitment }) => {
  const { t } = useTranslation('tms');

  return (
    <FormInput
      icon={IconCalendar}
      label={t('Cancel by')}
      type="date"
      name="cancelBy"
      defaultValue={row?.cancelBy ?? ''}
    />
  );
};

export const QuantityField = ({
  confirmed,
  value,
}: {
  confirmed?: boolean;
  value?: number | null;
}) => {
  const { t } = useTranslation('tms');

  return (
    <FormInput
      icon={IconReceipt}
      label={confirmed ? t('Confirmed quantity') : t('Required quantity')}
      name={confirmed ? 'confirmedQuantity' : 'quantity'}
      type="number"
      step={0.001}
      min={0.001}
      max={1_000_000}
      defaultValue={value ?? undefined}
      required={confirmed}
    />
  );
};

export const NotesAndRequirement = ({ row }: { row?: Commitment }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormCheck
        icon={IconAlertCircle}
        label={t('Required for departure')}
        name="required"
        hint={t('Blocks readiness until the supplier confirms the full quantity.')}
        defaultChecked={row?.required}
      />
      <FormTextarea
        icon={IconNotes}
        label={t('Staff notes')}
        name="notes"
        rows={3}
        defaultValue={row?.notes}
        maxLength={5000}
      />
    </>
  );
};

const ServiceDates = ({ departure, row }: { departure: Departure; row?: Commitment }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput
        icon={IconCalendar}
        label={t('Service start date')}
        name="startDate"
        type="date"
        defaultValue={row?.startDate ?? departure.startDate}
        required
      />
      <FormInput
        icon={IconCalendar}
        label={t('Service end date')}
        name="endDate"
        type="date"
        defaultValue={row?.endDate ?? departure.endDate}
        required
      />
      <MoreFields>
        <OptionalSection
          label={t('Service times and deadlines')}
          icon={IconClock}
          filled={Boolean(row?.startTime || row?.endTime || row?.confirmBy || row?.cancelBy)}
        >
          <FormInput
            icon={IconClock}
            label={t('Service start time')}
            name="startTime"
            type="time"
            defaultValue={row?.startTime ?? ''}
            hint={t('Times use the organisation time zone. Leave both blank for a full day.')}
          />
          <FormInput
            icon={IconClock}
            label={t('Service end time')}
            name="endTime"
            type="time"
            defaultValue={row?.endTime ?? ''}
          />
          <FormInput
            icon={IconCalendar}
            label={t('Confirm by')}
            name="confirmBy"
            type="date"
            defaultValue={row?.confirmBy ?? ''}
          />
          <CancellationDeadline row={row} />
        </OptionalSection>
      </MoreFields>
    </>
  );
};

const NO_SERVICE = 'no-service';

const ServiceFields = ({ row }: { row?: Commitment }) => {
  const { t } = useTranslation('tms');
  const [supplierId, setSupplierId] = useState(row?.supplierId ?? '');
  const [serviceId, setServiceId] = useState(row?.serviceId ?? '');

  const supplier = useQuery({
    ...orpc.suppliers.get.queryOptions({ input: { id: supplierId } }),
    enabled: Boolean(supplierId),
  });

  const services =
    supplier.data?.services.filter((item) => item.active || item.id === row?.serviceId) ?? [];

  const service = services.find((item) => item.id === serviceId);
  const keepTerms = Boolean(row && row.serviceId === (serviceId || null));

  return (
    <>
      <SupplierPicker
        name="supplierId"
        defaultValue={
          row?.supplierId ? { id: row.supplierId, name: row.supplierName ?? row.supplierId } : null
        }
        none={{ value: '', label: t('Supplier undecided') }}
        onChange={(picked) => {
          setSupplierId(picked?.id ?? '');
          setServiceId('');
        }}
      />
      <ErrorText error={supplier.error} />
      {!!supplierId && (
        <FormSelect
          key={supplierId}
          icon={IconTool}
          label={t('Catalogue service')}
          name="catalogueService"
          options={[NO_SERVICE, ...services.map(({ id }) => id)]}
          names={{
            [NO_SERVICE]: t('No catalogue service'),
            ...Object.fromEntries(services.map(({ id, name }) => [id, name])),
          }}
          defaultValue={serviceId || NO_SERVICE}
          onChange={(id) => setServiceId(id === NO_SERVICE ? '' : id)}
        />
      )}
      <input type="hidden" name="serviceId" value={serviceId} />
      <FormSelect
        key={`category-${serviceId}-${service?.id}`}
        icon={IconCategory}
        label={t('Category')}
        name="category"
        options={COST_CATEGORIES}
        defaultValue={(keepTerms ? row?.category : service?.category) ?? 'other'}
      />
      <FormSelect
        key={`unit-${serviceId}-${service?.id}`}
        icon={IconReceipt}
        label={t('Unit')}
        name="unit"
        options={SERVICE_UNITS}
        defaultValue={(keepTerms ? row?.unit : service?.unit) ?? 'per_group'}
      />
    </>
  );
};

export const RequirementFields = ({
  departure,
  row,
}: {
  departure: Departure;
  row?: Commitment;
}) => {
  const { t } = useTranslation('tms');
  const finance = useAgreedPrice();

  return (
    <>
      <FormGroup title={t('Service details')}>
        <FormInput
          icon={IconTool}
          label={t('Service requirement')}
          name="title"
          defaultValue={row?.title}
          maxLength={200}
          required
        />
        <ServiceFields row={row} />
        <QuantityField value={row?.quantity} />
      </FormGroup>
      <FormGroup title={t('Departure details')}>
        <ServiceDates departure={departure} row={row} />
        <NotesAndRequirement row={row} />
      </FormGroup>
      {finance && (
        <MoreFields>
          <OptionalSection
            label={t('Supplier price')}
            icon={IconCoins}
            filled={row?.agreedAmount != null}
          >
            <AgreedPrice row={row} />
          </OptionalSection>
        </MoreFields>
      )}
    </>
  );
};
