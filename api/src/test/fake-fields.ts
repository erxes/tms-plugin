import type { z } from 'zod';
import { ORPCError } from '@orpc/server';

type FieldValue = z.infer<ReturnType<typeof z.json>>;

export interface FakeField {
  id: string;
  recordType: string;
  type: 'text' | 'number' | 'select';
  options?: string[];
  required?: boolean;
}

const invalidValue = (fieldId: string) =>
  new ORPCError('INVALID_INPUT', {
    status: 400,
    message: 'This value does not fit the field',
    data: { issues: [{ path: ['patch', fieldId], message: 'Invalid field value' }] },
  });

const fitsField = (field: FakeField, value: FieldValue) => {
  if (field.type === 'number') return typeof value === 'number';

  if (field.type === 'select') return typeof value === 'string' && field.options?.includes(value);

  return typeof value === 'string';
};

export const fieldsOf = (fields: Map<string, FakeField>) => ({
  check: async (input: {
    recordType: string;
    current: Record<string, FieldValue>;
    patch: Record<string, FieldValue | null>;
    create?: boolean;
  }) => {
    const values = { ...input.current };

    for (const [id, value] of Object.entries(input.patch)) {
      const field = fields.get(id);

      if (field?.recordType !== input.recordType) {
        throw invalidValue(id);
      }

      if (value === null || value === '') {
        delete values[id];
      } else if (fitsField(field, value)) {
        values[id] = value;
      } else {
        throw invalidValue(id);
      }
    }

    for (const field of fields.values()) {
      if (input.create && field.required && field.recordType === input.recordType) {
        if (values[field.id] === undefined) throw invalidValue(field.id);
      }
    }

    return { values };
  },
});
