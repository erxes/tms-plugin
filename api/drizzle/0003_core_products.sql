DROP INDEX "tms_suppliers_org_name_key";--> statement-breakpoint
ALTER TABLE "tms_tours" ADD COLUMN "product_id" text;--> statement-breakpoint
ALTER TABLE "tms_tours" ADD COLUMN "product_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tms_suppliers" ADD COLUMN "synced_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "tms_tours_org_product_key" ON "tms_tours" USING btree ("org_id","product_id") WHERE "tms_tours"."product_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "tms_suppliers_org_company_key" ON "tms_suppliers" USING btree ("org_id","company_id") WHERE "tms_suppliers"."company_id" is not null;--> statement-breakpoint
CREATE INDEX "tms_suppliers_org_name_idx" ON "tms_suppliers" USING btree ("org_id","name");