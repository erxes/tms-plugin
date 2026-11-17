-- Customers' bookings and trips, as core's customer filter reads them (the
-- manifest's `relations`): "bookings ≥ 2 where status is Completed", "a trip
-- departing in the last year". One row per related record; `record_id` is the
-- core customer: the booker of a booking, the traveller of a trip, so only
-- bookings and passengers linked to a core customer count.
-- They read as their owner, this plugin's role, so the tables' row level
-- security keeps each to the organisation core is filtering. Choices read as the
-- filter shows them ("In progress"), and money is in the smallest unit of the
-- booking's currency.

CREATE VIEW "tms_customer_bookings" AS
SELECT
  b."org_id",
  b."customer_id" AS "record_id",
  t."product_id" AS "product",
  t."name" AS "tour",
  t."destination",
  CASE b."status"
    WHEN 'pending' THEN 'Pending'
    WHEN 'on_hold' THEN 'On hold'
    WHEN 'confirmed' THEN 'Confirmed'
    WHEN 'in_progress' THEN 'In progress'
    WHEN 'completed' THEN 'Completed'
    WHEN 'cancelled' THEN 'Cancelled'
    WHEN 'no_show' THEN 'No show'
  END AS "status",
  CASE b."channel"
    WHEN 'direct' THEN 'Direct'
    WHEN 'agent' THEN 'Agent'
    WHEN 'website' THEN 'Website'
    WHEN 'api' THEN 'API'
  END AS "channel",
  (SELECT count(*)::integer FROM "tms_passengers" p
    WHERE p."org_id" = b."org_id" AND p."booking_id" = b."id") AS "passengers",
  b."total_amount" AS "total",
  b."paid_amount" AS "paid",
  b."currency",
  d."start_date" AS "departs_on",
  b."created_at" AS "booked_at"
FROM "tms_bookings" b
JOIN "tms_tours" t ON t."org_id" = b."org_id" AND t."id" = b."tour_id"
JOIN "tms_departures" d ON d."org_id" = b."org_id" AND d."id" = b."departure_id"
WHERE b."customer_id" IS NOT NULL;
--> statement-breakpoint
CREATE VIEW "tms_customer_trips" AS
SELECT
  p."org_id",
  p."customer_id" AS "record_id",
  t."product_id" AS "product",
  t."name" AS "tour",
  t."destination",
  CASE b."status"
    WHEN 'pending' THEN 'Pending'
    WHEN 'on_hold' THEN 'On hold'
    WHEN 'confirmed' THEN 'Confirmed'
    WHEN 'in_progress' THEN 'In progress'
    WHEN 'completed' THEN 'Completed'
    WHEN 'cancelled' THEN 'Cancelled'
    WHEN 'no_show' THEN 'No show'
  END AS "status",
  CASE p."attendance"
    WHEN 'expected' THEN 'Expected'
    WHEN 'checked_in' THEN 'Checked in'
    WHEN 'no_show' THEN 'No show'
  END AS "attendance",
  d."start_date" AS "departs_on"
FROM "tms_passengers" p
JOIN "tms_bookings" b ON b."org_id" = p."org_id" AND b."id" = p."booking_id"
JOIN "tms_tours" t ON t."org_id" = b."org_id" AND t."id" = b."tour_id"
JOIN "tms_departures" d ON d."org_id" = p."org_id" AND d."id" = p."departure_id"
WHERE p."customer_id" IS NOT NULL;
--> statement-breakpoint
-- Core reads them as erxes_core_reader, its role for plugins' views.
GRANT SELECT ON "tms_customer_bookings", "tms_customer_trips" TO erxes_core_reader;
