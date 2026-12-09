import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { router } from '#/router.ts';
import { FIELD_LABELS } from '#/sentences.ts';

/** The fields an update route takes, as its input schema names them. */
const fieldsOf = (procedure: { '~orpc': { inputSchema?: unknown } }) => {
  const schema = procedure['~orpc'].inputSchema;

  return schema instanceof z.ZodObject ? Object.keys(schema.shape) : [];
};

describe('activity field labels', () => {
  it('names every field an update can change, in English and Mongolian', () => {
    const editable = [
      router.tours.update,
      router.bookings.update,
      router.departures.update,
      router.suppliers.update,
      router.resources.update,
      router.channels.update,
    ].flatMap(fieldsOf);

    // The record's id, and the itinerary a departure runs, are not changes a summary names.
    const named = editable.filter((key) => !['id', 'itineraryId'].includes(key));

    expect(named.length).toBeGreaterThan(40);
    expect(named.filter((key) => !FIELD_LABELS[key])).toEqual([]);
    expect(Object.values(FIELD_LABELS).filter(([en, mn]) => !en.trim() || !mn.trim())).toEqual([]);
  });
});
