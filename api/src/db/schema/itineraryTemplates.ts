import { foreignKey, index, integer, jsonb, text } from 'drizzle-orm/pg-core';
import type { z } from 'zod';
import type { TemplateDay } from '../../modules/tours/daySchema.ts';
import type { TemplatePhoto } from '../../modules/tours/itineraryGallery.ts';
import { base, table } from '../table.ts';
import { channels, CONTENT_LANGUAGES } from './catalog.ts';

/** The ordered plan is copied into a tour once. Tours never refer back to the template. */
export const itineraryTemplates = table(
  'itinerary_templates',
  {
    ...base(),
    name: text().notNull(),
    channelId: text(),
    contentLanguage: text({ enum: CONTENT_LANGUAGES }).notNull(),
    durationDays: integer().notNull(),
    notes: text().notNull(),
    coverImageId: text(),
    days: jsonb().$type<z.output<typeof TemplateDay>[]>().notNull(),
    pictures: jsonb().$type<z.output<typeof TemplatePhoto>[]>().notNull(),
    createdBy: text().notNull(),
  },
  (t) => [
    index('tms_itinerary_templates_org_created_idx').on(t.orgId, t.createdAt, t.id),
    foreignKey({
      name: 'tms_itinerary_templates_channel_fk',
      columns: [t.orgId, t.channelId],
      foreignColumns: [channels.orgId, channels.id],
    }),
  ],
);
