ALTER TABLE "tms_bookings" ADD COLUMN "refund_percent" integer;--> statement-breakpoint
ALTER TABLE "tms_settings" ADD COLUMN "timezone" text DEFAULT 'UTC' NOT NULL;