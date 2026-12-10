import { useMutation, useQuery } from '@tanstack/react-query';
import {
  IconBed,
  IconCalendar,
  IconCoins,
  IconPlus,
  IconTag,
  IconUsers,
} from '@tabler/icons-react';
import { Button, PanelSection, fromAmountInput, toAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowButton } from '~/components/Cells.tsx';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { FormDate } from '~/components/DateFields.tsx';
import { DeparturePicker } from '~/components/RecordPickers.tsx';
import { Section } from '~/components/Page.tsx';
import { channelOf, ChannelSelect, useChannelNames } from '@/channels/ChannelSelect.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { int, optional, text } from '~/lib/form.ts';
import { day, label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { oneOf, PASSENGER_TYPES } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

type Rule = Outputs['prices']['list'][number];

const EVERY_DEPARTURE = 'all';

/** A departure-level rule's departure, as `TB-0412 · 12 Jun`. */
const departureOf = (rule: Rule) =>
  rule.departureCode && rule.departureStartDate
    ? `${rule.departureCode} · ${day(rule.departureStartDate)}`
    : '';

const validity = (rule: Rule) =>
  rule.validFrom || rule.validUntil
    ? `${rule.validFrom ? day(rule.validFrom) : '…'} – ${rule.validUntil ? day(rule.validUntil) : '…'}`
    : '';

const RemoveRule = ({ rule }: { rule: Rule }) => {
  const { t } = useTranslation('tms');

  const remove = useMutation(
    orpc.prices.remove.mutationOptions(
      useAfterChange([orpc.prices.key(), orpc.tours.publishCheck.key()]),
    ),
  );

  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={remove.isPending}
      onClick={() => remove.mutate({ id: rule.id })}
    >
      {t('Remove')}
    </Button>
  );
};

/** A per-group tour's rule prices the whole group; it is stored as an adult rule. */
const pricedFor = (tour: Tour, rule: Rule) =>
  label(tour.pricingMode === 'per_group' ? 'group' : rule.passengerType);

const columnsOf = (
  tour: Tour,
  channels: Map<string, string>,
  edit?: (rule: Rule) => void,
): Column<Rule>[] => [
  {
    header: 'Passenger',
    cell: (row) =>
      edit ? (
        <RowButton onClick={() => edit(row)}>{pricedFor(tour, row)}</RowButton>
      ) : (
        pricedFor(tour, row)
      ),
  },
  { header: 'Price', cell: (row) => money(row.amount, tour.currency), align: 'end' },
  {
    header: 'Single room',
    cell: (row) => (row.singleSupplement ? money(row.singleSupplement, tour.currency) : ''),
    align: 'end',
  },
  { header: 'From group of', cell: (row) => row.minPassengers },
  { header: 'Valid', cell: validity },
  {
    header: 'Departure only',
    cell: departureOf,
  },
  {
    header: 'Channel only',
    cell: (row) => (row.channelId ? (channels.get(row.channelId) ?? '✓') : ''),
  },
  { header: 'Label', cell: (row) => row.label },
  ...(edit ? [{ header: 'Actions', cell: (row: Rule) => <RemoveRule rule={row} /> }] : []),
];

const fieldsOf = (form: FormData, currency: string) => {
  const departureId = text(form, 'departureId');

  return {
    departureId: departureId === EVERY_DEPARTURE ? null : departureId || null,
    channelId: channelOf(form),
    passengerType: oneOf(PASSENGER_TYPES, text(form, 'passengerType')),
    amount: fromAmountInput(text(form, 'amount'), currency),
    singleSupplement: fromAmountInput(text(form, 'singleSupplement') || '0', currency),
    minPassengers: int(form, 'minPassengers') || 1,
    validFrom: optional(form, 'validFrom'),
    validUntil: optional(form, 'validUntil'),
    label: text(form, 'label'),
  };
};

const limitedBy = (rule?: Rule) =>
  Boolean(
    rule &&
    (rule.departureId ||
      rule.channelId ||
      rule.validFrom ||
      rule.validUntil ||
      rule.minPassengers > 1),
  );

const RuleLimits = ({ tourId, rule }: { tourId: string; rule?: Rule }) => {
  const { t } = useTranslation('tms');

  return (
    <FormGroup title={t('Only for')}>
      <DeparturePicker
        name="departureId"
        filter={{ tourId }}
        none={{ value: EVERY_DEPARTURE, label: t('Every departure') }}
        defaultValue={rule?.departureId ? { id: rule.departureId, name: departureOf(rule) } : null}
      />
      <FormDate
        icon={IconCalendar}
        label={t('Starts from')}
        name="validFrom"
        defaultValue={rule?.validFrom ?? ''}
      />
      <FormDate
        icon={IconCalendar}
        label={t('Starts until')}
        name="validUntil"
        defaultValue={rule?.validUntil ?? ''}
      />
      <FormInput
        icon={IconUsers}
        label={t('Group of')}
        name="minPassengers"
        type="number"
        min={1}
        hint={t('Applies from this many passengers.')}
        defaultValue={rule && rule.minPassengers > 1 ? rule.minPassengers : ''}
      />
      <ChannelSelect
        label={t('Channel')}
        none={t('Every channel')}
        defaultValue={rule?.channelId}
      />
    </FormGroup>
  );
};

const RuleFields = ({ tour, rule }: { tour: Tour; rule?: Rule }) => {
  const { t } = useTranslation('tms');
  const [limited, setLimited] = useState(() => limitedBy(rule));

  const major = (amount: number | undefined) =>
    amount === undefined ? undefined : toAmountInput(amount, tour.currency);

  const perGroup = tour.pricingMode === 'per_group';

  return (
    <>
      {perGroup ? (
        <input type="hidden" name="passengerType" value="adult" />
      ) : (
        <FormSelect
          icon={IconUsers}
          label={t('Passenger')}
          name="passengerType"
          options={PASSENGER_TYPES}
          defaultValue={rule?.passengerType ?? 'adult'}
        />
      )}
      <FormInput
        icon={IconCoins}
        label={perGroup ? t('Group price') : t('Price')}
        hint={perGroup ? t('One price for the whole group, whatever its passengers.') : undefined}
        name="amount"
        type="number"
        step="any"
        min={0}
        required
        placeholder={tour.currency}
        defaultValue={major(rule?.amount)}
      />
      <FormInput
        icon={IconBed}
        label={t('Single room')}
        name="singleSupplement"
        type="number"
        step="any"
        min={0}
        hint={t('Extra per passenger in a room alone.')}
        placeholder={tour.currency}
        defaultValue={rule?.singleSupplement ? major(rule.singleSupplement) : ''}
      />
      <FormInput icon={IconTag} label={t('Label')} name="label" defaultValue={rule?.label} />
      {limited ? (
        <RuleLimits tourId={tour.id} rule={rule} />
      ) : (
        <div>
          <Button type="button" size="sm" variant="ghost" onClick={() => setLimited(true)}>
            <IconPlus />
            {t('Limit by date, departure, group or channel')}
          </Button>
        </div>
      )}
    </>
  );
};

const RuleForm = ({
  tour,
  rule,
  onDone,
  onEdit,
}: {
  tour: Tour;
  rule?: Rule;
  onDone: () => void;
  onEdit?: (dirty: boolean) => void;
}) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange([orpc.prices.key(), orpc.tours.publishCheck.key()], onDone);
  const create = useMutation(orpc.prices.create.mutationOptions(after));
  const update = useMutation(orpc.prices.update.mutationOptions(after));
  const saving = rule ? update : create;

  const save = (form: FormData) => {
    const fields = fieldsOf(form, tour.currency);

    if (rule) update.mutate({ id: rule.id, ...fields });
    else create.mutate({ tourId: tour.id, ...fields });
  };

  return (
    <PanelSection title={rule ? t('Edit price') : t('New price')}>
      <SaveForm
        save={save}
        error={saving.error}
        lockWhileSaving
        pending={saving.isPending}
        submit={rule ? t('Save price') : t('Add price')}
        onCancel={onDone}
      >
        <div className="contents" onChange={() => onEdit?.(true)} onInput={() => onEdit?.(true)}>
          <RuleFields tour={tour} rule={rule} />
        </div>
      </SaveForm>
    </PanelSection>
  );
};

/**
 * Price rules. A channel's own rule wins, then a departure's, then a dated
 * (seasonal) one, then the rule for the largest group size the booking reaches.
 */
export const Prices = ({ tour, onEdit }: { tour: Tour; onEdit?: (dirty: boolean) => void }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const manage = can('tms.price.manage');
  const rules = useQuery(orpc.prices.list.queryOptions({ input: { tourId: tour.id } }));

  const channels = useChannelNames();
  const [editing, setEditing] = useState<Rule | 'new' | null>(null);

  if (tour.pricingMode === 'on_request') {
    return (
      <Section title={t('Prices')}>
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
          {t('Priced on request: each enquiry gets its own quote, so this tour has no price list.')}
        </p>
      </Section>
    );
  }

  if (editing) {
    return (
      <RuleForm
        tour={tour}
        rule={editing === 'new' ? undefined : editing}
        onEdit={onEdit}
        onDone={() => {
          onEdit?.(false);
          setEditing(null);
        }}
      />
    );
  }

  return (
    <Section
      title={t('Prices')}
      actions={
        manage && (
          <Button variant="outline" onClick={() => setEditing('new')}>
            <IconPlus />
            {t('New price')}
          </Button>
        )
      }
    >
      <DataList
        rows={rules.data ?? []}
        rowKey={(row) => row.id}
        columns={columnsOf(tour, channels, manage ? setEditing : undefined)}
        pending={rules.isPending}
        error={rules.error}
        empty={t('No prices yet')}
      />
    </Section>
  );
};
