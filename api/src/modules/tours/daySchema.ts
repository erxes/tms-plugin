import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { itineraryDays } from '#/db/schema/catalog.ts';
import { conflict, say, Id, Name, Short, Tags, Text, TimeOfDay } from '../shared.ts';
import { DayTranslations } from './dayWords.ts';

const ItineraryDay = createSelectSchema(itineraryDays, {
  translations: DayTranslations,
}).omit({
  orgId: true,
  itineraryId: true,
  createdAt: true,
  updatedAt: true,
});

/** A day as travellers read it: in their language, without the supplier, notes or translations. */
export const PublicDay = ItineraryDay.omit({
  supplierId: true,
  notes: true,
  translations: true,
  imageIds: true,
});

const DayFields = z.object({
  dayNumber: z.int().min(1).max(365),
  title: Name,
  description: Text.default(''),
  location: Short.default(''),
  startTime: TimeOfDay.nullable().default(null),
  endTime: TimeOfDay.nullable().default(null),
  activities: Tags.default([]),
  meals: Tags.default([]),
  accommodation: Short.default(''),
  transport: Short.default(''),
  supplierId: Id.nullable().default(null),
  notes: Text.default(''),
});

const inOrder = (day: z.infer<typeof DayFields>) =>
  !day.startTime || !day.endTime || day.startTime < day.endTime;

/** Meeting is a local time. The other details are plain, multiline traveller copy. */
export const Guidance = z.object({
  meetingPoint: Short.optional(),
  meetingTime: TimeOfDay.nullable().optional(),
  preparation: Text.optional(),
  safety: Text.optional(),
  optionalActivities: Text.optional(),
});

const endsAfterStart = { message: 'A day entry ends after it starts', path: ['endTime'] };

/** A day entry in its tour's own language, as a quotation's programme has it. */
export const DayInput = DayFields.refine(inOrder, endsAfterStart);

/** An itinerary's day entry: its own words, and its words in the tour's other language. */
export const ItineraryDayInput = DayFields.extend(Guidance.shape)
  .extend({
    id: Id.optional(),
    copiedFromId: Id.optional(),
    imageIds: z.array(Id).max(5).default([]),
    translations: DayTranslations.optional(),
  })
  .refine(inOrder, endsAfterStart);

export const EditedDay = ItineraryDay.extend({ supplierName: z.string().nullable() });

export const TemplateDay = DayFields.extend(Guidance.shape).refine(inOrder, endsAfterStart);

/** Every day of the tour has a plan, and no plan falls after the last day. */
export const checkDays = (days: { dayNumber: number }[], durationDays: number) => {
  const numbers = new Set(days.map((day) => day.dayNumber));

  const missing = Array.from({ length: durationDays }, (_, index) => index + 1).filter(
    (day) => !numbers.has(day),
  );

  const beyond = [...numbers].filter((day) => day > durationDays);

  if (missing.length || beyond.length) {
    throw conflict(
      'The itinerary must cover days 1 to {{days}}: {{problems}}',
      {
        days: durationDays,
        problems: [
          ...(missing.length ? [say('days missing: {{days}}', { days: missing.join(', ') })] : []),
          ...(beyond.length
            ? [say('days past the end: {{days}}', { days: beyond.join(', ') })]
            : []),
        ],
      },
      { missing, beyond },
    );
  }
};
