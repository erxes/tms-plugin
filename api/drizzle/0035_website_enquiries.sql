ALTER TABLE "tms_enquiries" ADD COLUMN "contact_email" text;--> statement-breakpoint
ALTER TABLE "tms_enquiries" ADD COLUMN "contact_phone" text;--> statement-breakpoint
ALTER TABLE "tms_enquiries" ADD COLUMN "channel_id" text;--> statement-breakpoint
ALTER TABLE "tms_enquiries" ADD COLUMN "website_request_id" text;--> statement-breakpoint
ALTER TABLE "tms_enquiries" ADD COLUMN "website_request_hash" text;--> statement-breakpoint
ALTER TABLE "tms_enquiries" ADD CONSTRAINT "tms_enquiries_channel_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."tms_channels"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tms_enquiries_website_request_key" ON "tms_enquiries" USING btree ("org_id","channel_id","website_request_id") WHERE "tms_enquiries"."website_request_id" is not null;