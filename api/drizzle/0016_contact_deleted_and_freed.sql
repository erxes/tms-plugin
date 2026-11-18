ALTER TABLE "tms_bookings" ADD COLUMN "customer_deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tms_passengers" ADD COLUMN "customer_deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tms_assignments" ADD COLUMN "freed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tms_suppliers" ADD COLUMN "company_deleted_at" timestamp with time zone;