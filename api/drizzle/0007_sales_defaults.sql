ALTER TABLE "tms_settings" ADD COLUMN "sales_close_hours" integer;--> statement-breakpoint
ALTER TABLE "tms_settings" ADD COLUMN "deposit_percent" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_settings" ADD COLUMN "confirm_needs_deposit" boolean DEFAULT false NOT NULL;