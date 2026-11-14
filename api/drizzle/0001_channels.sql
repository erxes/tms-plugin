CREATE TABLE "tms_channels" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'api' NOT NULL,
	"commission_percent" numeric(5, 2) DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "tms_channels_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "tms_api_keys" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"channel_id" text NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"scopes" text[] NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"created_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tms_channel_listings" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"channel_id" text NOT NULL,
	"tour_id" text NOT NULL,
	"departure_id" text,
	"published" boolean DEFAULT true NOT NULL,
	"commission_percent" numeric(5, 2),
	"allocation" integer,
	"cutoff_days" integer,
	"external_product_id" text
);
--> statement-breakpoint
ALTER TABLE "tms_price_rules" ADD COLUMN "channel_id" text;--> statement-breakpoint
ALTER TABLE "tms_bookings" ADD COLUMN "channel_id" text;--> statement-breakpoint
ALTER TABLE "tms_holds" ADD COLUMN "channel_id" text;--> statement-breakpoint
ALTER TABLE "tms_api_keys" ADD CONSTRAINT "tms_api_keys_channel_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."tms_channels"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_channel_listings" ADD CONSTRAINT "tms_channel_listings_channel_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."tms_channels"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_channel_listings" ADD CONSTRAINT "tms_channel_listings_tour_fk" FOREIGN KEY ("org_id","tour_id") REFERENCES "public"."tms_tours"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_channel_listings" ADD CONSTRAINT "tms_channel_listings_departure_fk" FOREIGN KEY ("org_id","departure_id") REFERENCES "public"."tms_departures"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tms_channels_org_name_key" ON "tms_channels" USING btree ("org_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "tms_api_keys_org_hash_key" ON "tms_api_keys" USING btree ("org_id","key_hash");--> statement-breakpoint
CREATE INDEX "tms_api_keys_org_channel_idx" ON "tms_api_keys" USING btree ("org_id","channel_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tms_channel_listings_org_target_key" ON "tms_channel_listings" USING btree ("org_id","channel_id","tour_id",coalesce("departure_id", ''));--> statement-breakpoint
CREATE INDEX "tms_channel_listings_org_tour_idx" ON "tms_channel_listings" USING btree ("org_id","tour_id");--> statement-breakpoint
ALTER TABLE "tms_price_rules" ADD CONSTRAINT "tms_price_rules_channel_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."tms_channels"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_bookings" ADD CONSTRAINT "tms_bookings_channel_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."tms_channels"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_holds" ADD CONSTRAINT "tms_holds_channel_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."tms_channels"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tms_bookings_org_channel_idx" ON "tms_bookings" USING btree ("org_id","channel_id","departure_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_channels');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_channel_listings');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_api_keys');
