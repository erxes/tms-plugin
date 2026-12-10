import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { RevisionContent } from '#/db/schema/content.ts';
import { conflict } from '../shared.ts';

export const ContentToken = z.string().regex(/^[a-f0-9]{64}$/u);

/** JSONB can reorder object keys between a draft and the saved revision. Array order matters. */
export const contentToken = (content: unknown) =>
  createHash('sha256')
    .update(
      JSON.stringify(content, (_key, value: unknown) =>
        value && typeof value === 'object' && !Array.isArray(value)
          ? Object.fromEntries(
              Object.entries(value).toSorted(([left], [right]) => left.localeCompare(right)),
            )
          : value,
      ),
    )
    .digest('hex');

export const tourReviewToken = (
  version: number,
  content: RevisionContent,
  itineraryId: string | null,
) => contentToken([version, content, itineraryId]);

export const reviewedTourChanged = () =>
  conflict('The tour changed after review. Review the saved draft before publishing.');
