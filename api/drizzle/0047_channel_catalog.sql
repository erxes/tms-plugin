ALTER TABLE "tms_addon_library" ADD COLUMN "channel_id" text;--> statement-breakpoint
ALTER TABLE "tms_destinations" ADD COLUMN "channel_id" text;--> statement-breakpoint
ALTER TABLE "tms_tour_categories" ADD COLUMN "channel_id" text;--> statement-breakpoint
ALTER TABLE "tms_promotions" ADD COLUMN "channel_id" text;--> statement-breakpoint
ALTER TABLE "tms_addon_library" ADD CONSTRAINT "tms_addon_library_channel_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."tms_channels"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_destinations" ADD CONSTRAINT "tms_destinations_channel_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."tms_channels"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_tour_categories" ADD CONSTRAINT "tms_tour_categories_channel_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."tms_channels"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_promotions" ADD CONSTRAINT "tms_promotions_channel_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."tms_channels"("org_id","id") ON DELETE no action ON UPDATE no action;