import {
  type AppliesTo,
  fieldRequired,
  fieldShows,
  groupApplies,
  type PluginRecordType,
} from '@erxes/core-contract';
import { orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { PanelFormRow, type TDataValue } from 'erxes-ui';
import { type Field, iconOf, kindOf } from './fieldKinds.ts';
import { FieldInput } from './FieldInputs.tsx';

type Values = Record<string, TDataValue>;

/** The record type's fields core keeps, in order, with the groups each one's in. */
const useDataFields = (recordType: PluginRecordType) => {
  const input = { recordType };
  const fields = useQuery(core.dataFields.list.queryOptions({ input })).data?.data ?? [];
  const groups = useQuery(core.dataFieldGroups.list.queryOptions({ input })).data?.data ?? [];
  const appliesTo = new Map(groups.map((group) => [group.id, group.appliesTo]));

  return fields
    .filter((field) => !field.settings.hidden && kindOf(field))
    .map((field) => ({ field, appliesTo: appliesTo.get(field.groupId ?? '') ?? {} }));
};

/** Values by field id as core's conditions read them, by field key. */
const byKey = (fields: Field[], values: Values) =>
  Object.fromEntries(fields.map((field) => [field.key, values[field.id] ?? null]));

/**
 * A new record's rows for the fields of `recordType` its `appliesTo` shows and the create form
 * asks for, each while its `visibleWhen` and `hiddenWhen` show it by the values filled in so
 * far. A change that hides a field drops its value, and so on down the fields that read it, so
 * a record keeps only what its form showed. Core refuses a required one left empty.
 */
export const FieldRows = ({
  recordType,
  appliesTo,
  values,
  onChange,
}: {
  recordType: PluginRecordType;
  appliesTo: AppliesTo;
  values: Values;
  onChange: (values: Values) => void;
}) => {
  const asked = useDataFields(recordType)
    .filter(({ appliesTo: of }) => groupApplies(of, appliesTo))
    .map(({ field }) => field)
    .filter((field) => field.settings.showInCreate !== false);

  const shownBy = (next: Values) =>
    asked.filter((field) => fieldShows(field.settings, byKey(asked, next)));

  const keptOf = (next: Values) => {
    const shown = new Set(shownBy(next).map((field) => field.id));

    return Object.fromEntries(Object.entries(next).filter(([key]) => shown.has(key)));
  };

  const set = (id: string, value: TDataValue) => {
    let next: Values = { ...values, [id]: value };
    let kept = keptOf(next);

    // Each pass drops at least one value, so this ends.
    while (Object.keys(kept).length < Object.keys(next).length) {
      next = kept;
      kept = keptOf(next);
    }

    onChange(kept);
  };

  return shownBy(values).map((field) => (
    <PanelFormRow
      key={field.id}
      label={field.label}
      icon={iconOf(field)}
      required={fieldRequired(field.settings, byKey(asked, values))}
    >
      <FieldInput
        field={field}
        value={values[field.id] ?? undefined}
        onChange={(value) => set(field.id, value)}
      />
    </PanelFormRow>
  ));
};
