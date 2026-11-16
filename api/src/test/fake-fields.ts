import { ORPCError } from '@orpc/server';

type FieldValue = string | number | boolean | string[];

export interface FakeField {
  id: string;
  contentType: string;
  type: 'text' | 'number' | 'select';
  options?: string[];
}

const invalidValue = (fieldId: string) =>
  new ORPCError('INVALID_FIELD_VALUE', {
    status: 400,
    message: 'This value does not fit the field',
    data: { fieldId },
  });

const fitsField = (field: FakeField, value: FieldValue) => {
  if (field.type === 'number') return typeof value === 'number';

  if (field.type === 'select') return typeof value === 'string' && field.options?.includes(value);

  return typeof value === 'string';
};

export const fieldsOf = (fields: Map<string, FakeField>) => ({
  check: async (input: {
    contentType: string;
    current: Record<string, FieldValue>;
    patch: Record<string, FieldValue | null>;
  }) => {
    const values = { ...input.current };

    for (const [id, value] of Object.entries(input.patch)) {
      const field = fields.get(id);

      if (field?.contentType !== input.contentType) {
        throw new ORPCError('INVALID_FIELD', {
          status: 400,
          message: `Unknown ${input.contentType} field`,
          data: { fieldId: id },
        });
      }

      if (value === null || value === '') {
        delete values[id];
      } else if (fitsField(field, value)) {
        values[id] = value;
      } else {
        throw invalidValue(id);
      }
    }

    return { values };
  },
});
