ALTER TABLE "tms_channels" ADD COLUMN "payment_gateway_ids" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_channels" ADD COLUMN "ebarimt_id" text;--> statement-breakpoint
ALTER TABLE "tms_settings" ADD COLUMN "payment_gateway_ids" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_settings" ADD COLUMN "ebarimt_id" text;