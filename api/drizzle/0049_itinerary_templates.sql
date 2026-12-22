CREATE TABLE "tms_itinerary_templates" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"channel_id" text,
	"content_language" text NOT NULL,
	"duration_days" integer NOT NULL,
	"notes" text NOT NULL,
	"cover_image_id" text,
	"days" jsonb NOT NULL,
	"pictures" jsonb NOT NULL,
	"created_by" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tms_itinerary_templates" ADD CONSTRAINT "tms_itinerary_templates_channel_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."tms_channels"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tms_itinerary_templates_org_created_idx" ON "tms_itinerary_templates" USING btree ("org_id","created_at","id");
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_itinerary_templates');
