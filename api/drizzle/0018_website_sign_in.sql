ALTER TABLE "tms_channels" ADD COLUMN "origins" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_channels" ADD COLUMN "website_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "tms_channels_org_website_key" ON "tms_channels" USING btree ("org_id","website_id");