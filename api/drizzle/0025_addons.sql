ALTER TABLE "tms_passengers" ADD CONSTRAINT "tms_passengers_org_id_key" UNIQUE("org_id","id");--> statement-breakpoint
CREATE TABLE "tms_addons" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"tour_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"unit" text DEFAULT 'per_passenger' NOT NULL,
	"price" bigint NOT NULL,
	"max_quantity" integer,
	"day_number" integer,
	"active" boolean DEFAULT true NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "tms_addons_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "tms_addons_price_check" CHECK ("tms_addons"."price" >= 0),
	CONSTRAINT "tms_addons_max_quantity_check" CHECK ("tms_addons"."max_quantity" is null or "tms_addons"."max_quantity" > 0),
	CONSTRAINT "tms_addons_day_number_check" CHECK ("tms_addons"."day_number" is null or "tms_addons"."day_number" > 0)
);
--> statement-breakpoint
CREATE TABLE "tms_booking_addons" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"booking_id" text NOT NULL,
	"addon_id" text NOT NULL,
	"passenger_id" text,
	"name" text NOT NULL,
	"unit" text NOT NULL,
	"unit_price" bigint NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "tms_booking_addons_org_booking_addon_passenger_key" UNIQUE NULLS NOT DISTINCT("org_id","booking_id","addon_id","passenger_id"),
	CONSTRAINT "tms_booking_addons_quantity_check" CHECK ("tms_booking_addons"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "tms_addons" ADD CONSTRAINT "tms_addons_tour_fk" FOREIGN KEY ("org_id","tour_id") REFERENCES "public"."tms_tours"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_booking_addons" ADD CONSTRAINT "tms_booking_addons_booking_fk" FOREIGN KEY ("org_id","booking_id") REFERENCES "public"."tms_bookings"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_booking_addons" ADD CONSTRAINT "tms_booking_addons_addon_fk" FOREIGN KEY ("org_id","addon_id") REFERENCES "public"."tms_addons"("org_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_booking_addons" ADD CONSTRAINT "tms_booking_addons_passenger_fk" FOREIGN KEY ("org_id","passenger_id") REFERENCES "public"."tms_passengers"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tms_addons_org_tour_idx" ON "tms_addons" USING btree ("org_id","tour_id","position");--> statement-breakpoint
CREATE INDEX "tms_booking_addons_org_addon_idx" ON "tms_booking_addons" USING btree ("org_id","addon_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_addons');--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_booking_addons');
