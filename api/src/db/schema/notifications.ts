import { date, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';

export const remindersSent = table(
  'reminders_sent',
  {
    ...base(),
    notice: text().notNull(),
    recordId: text().notNull(),
    startDate: date({ mode: 'string' }).notNull(),
  },
  (t) => [
    uniqueIndex('tms_reminders_sent_org_record_key').on(t.orgId, t.notice, t.recordId, t.startDate),
  ],
);
