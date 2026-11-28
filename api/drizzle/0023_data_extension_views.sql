CREATE VIEW "tms_booking_fields" AS
SELECT r.org_id, r.id, coalesce(p.values, '{}'::jsonb) AS custom_fields
FROM "tms_bookings" r
LEFT JOIN tms_properties p ON p.org_id = r.org_id AND p.record_id = r.id AND p.record_type = 'booking';
--> statement-breakpoint
GRANT SELECT ON "tms_booking_fields" TO erxes_core_reader;
--> statement-breakpoint
CREATE VIEW "tms_departure_fields" AS
SELECT r.org_id, r.id, coalesce(p.values, '{}'::jsonb) AS custom_fields
FROM "tms_departures" r
LEFT JOIN tms_properties p ON p.org_id = r.org_id AND p.record_id = r.id AND p.record_type = 'departure';
--> statement-breakpoint
GRANT SELECT ON "tms_departure_fields" TO erxes_core_reader;
--> statement-breakpoint
CREATE VIEW "tms_tour_fields" AS
SELECT r.org_id, r.id, coalesce(p.values, '{}'::jsonb) AS custom_fields
FROM "tms_tours" r
LEFT JOIN tms_properties p ON p.org_id = r.org_id AND p.record_id = r.id AND p.record_type = 'tour';
--> statement-breakpoint
GRANT SELECT ON "tms_tour_fields" TO erxes_core_reader;
--> statement-breakpoint
CREATE VIEW "tms_supplier_fields" AS
SELECT r.org_id, r.id, coalesce(p.values, '{}'::jsonb) AS custom_fields
FROM "tms_suppliers" r
LEFT JOIN tms_properties p ON p.org_id = r.org_id AND p.record_id = r.id AND p.record_type = 'supplier';
--> statement-breakpoint
GRANT SELECT ON "tms_supplier_fields" TO erxes_core_reader;
--> statement-breakpoint
CREATE VIEW "tms_resource_fields" AS
SELECT r.org_id, r.id, coalesce(p.values, '{}'::jsonb) AS custom_fields
FROM "tms_resources" r
LEFT JOIN tms_properties p ON p.org_id = r.org_id AND p.record_id = r.id AND p.record_type = 'resource';
--> statement-breakpoint
GRANT SELECT ON "tms_resource_fields" TO erxes_core_reader;
--> statement-breakpoint
CREATE VIEW "tms_channel_fields" AS
SELECT r.org_id, r.id, coalesce(p.values, '{}'::jsonb) AS custom_fields
FROM "tms_channels" r
LEFT JOIN tms_properties p ON p.org_id = r.org_id AND p.record_id = r.id AND p.record_type = 'channel';
--> statement-breakpoint
GRANT SELECT ON "tms_channel_fields" TO erxes_core_reader;
