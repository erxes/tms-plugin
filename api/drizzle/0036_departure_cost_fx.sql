ALTER TABLE "tms_costs" ADD COLUMN "planned_rate_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_costs" ADD COLUMN "actual_exchange_rate" numeric(18, 8);