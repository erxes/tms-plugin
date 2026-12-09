# Time zones

## What is stored

- **Instants** (a booking made, a payment, a quote, a hold or an offer ending, a
  sign-in) are `timestamptz` in Postgres and ISO strings in the API, always UTC.
- **Calendar days** (a departure's start and end, a payment's due date) are
  `date`: a day where the trip happens, with no zone. A departure's optional
  time and an itinerary's times are wall-clock text at the place.
- **The organisation's time zone** is `tms_settings.timezone` (`UTC` until
  someone sets it). It is the only zone TMS knows. Tours and departures have
  none of their own: a departure's time is read in the organisation's zone.

## What the organisation's zone decides

| Rule                                                        | Where                                 |
| ----------------------------------------------------------- | ------------------------------------- |
| Which day is "today": on sale, upcoming or past, overdue    | `dayIn`, `/site` `today`              |
| Days before departure for refund tiers and channel cutoffs  | `refunds.ts`, `allocation.ts`         |
| The sales close instant, from `salesCloseHours`, when saved | `cutoff.ts` (stored on the departure) |
| Hours reminders go out: 9:00 to 20:00                       | `reminders.ts`                        |
| A late payment: a due date before today                     | `schedule.ts`, `overdue.ts`           |
| The current month for MTO statistics                        | `mto/stats.ts`                        |
| Times shown to travellers on the website                    | `site/app/format.ts`                  |

## What the website shows

- Calendar days are written as stored, with no zone shift (`dateOf`, `datesOf`).
- Instants are written in the organisation's zone **with the zone's name**, so a
  visitor elsewhere reads them right: `8 Dec 2026, 04:29 GMT+8`,
  `22:29 UTC` (`timeOf`, `momentOf`). This covers the price's time at checkout,
  payments, receipts, a cancellation request, a waitlist offer's end and the
  sessions list.
- A hold's countdown is relative (minutes left) and needs no zone.

## Changing the organisation's zone to Asia/Ulaanbaatar

Nothing changes it automatically. An owner sets it in Settings › General. What
follows from the change:

- **Reminders move to Mongolian daytime.** With `UTC`, the 9:00–20:00 window is
  17:00–04:00 in Ulaanbaatar, so reminders go out in the evening and at night.
  With `Asia/Ulaanbaatar` they go out 9:00–20:00 local. Reminders already sent
  are keyed by notice, record and start date in `tms_reminders_sent`, so none
  is sent twice.
- **"Today" starts 8 hours earlier.** Between 16:00 and 24:00 UTC the day is
  already the next one. A departure leaves sale, a payment becomes late and an
  overdue cancellation can fire up to 8 hours sooner than with `UTC`.
- **Saved sales close instants stay as they are.** `cutoff.ts` computes them
  when a departure is saved; departures saved before the change keep the old
  instant until they are saved again. New ones use the new zone.
- **Times on the website** show `GMT+8` instead of `UTC`, 8 hours later on the
  clock. Calendar days do not move.
- **MTO statistics** pick the current month by the new "today".
