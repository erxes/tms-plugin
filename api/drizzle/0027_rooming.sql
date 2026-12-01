CREATE TABLE "tms_room_occupants" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"room_id" text NOT NULL,
	"passenger_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tms_rooms" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"departure_id" text NOT NULL,
	"room_type" text NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"unplanned_single" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "tms_rooms_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "tms_rooms_position_check" CHECK ("tms_rooms"."position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "tms_passengers" ADD COLUMN "room_type" text DEFAULT 'twin' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_passengers" ADD COLUMN "share_with_id" text;--> statement-breakpoint
ALTER TABLE "tms_room_occupants" ADD CONSTRAINT "tms_room_occupants_room_fk" FOREIGN KEY ("org_id","room_id") REFERENCES "public"."tms_rooms"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_room_occupants" ADD CONSTRAINT "tms_room_occupants_passenger_fk" FOREIGN KEY ("org_id","passenger_id") REFERENCES "public"."tms_passengers"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_rooms" ADD CONSTRAINT "tms_rooms_departure_fk" FOREIGN KEY ("org_id","departure_id") REFERENCES "public"."tms_departures"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tms_room_occupants_org_passenger_key" ON "tms_room_occupants" USING btree ("org_id","passenger_id");--> statement-breakpoint
CREATE INDEX "tms_room_occupants_org_room_idx" ON "tms_room_occupants" USING btree ("org_id","room_id");--> statement-breakpoint
CREATE INDEX "tms_rooms_org_departure_idx" ON "tms_rooms" USING btree ("org_id","departure_id","position");--> statement-breakpoint
ALTER TABLE "tms_passengers" ADD CONSTRAINT "tms_passengers_share_with_fk" FOREIGN KEY ("org_id","share_with_id") REFERENCES "public"."tms_passengers"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_rooms');--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_room_occupants');--> statement-breakpoint
ALTER TABLE "tms_passengers" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "tms_passengers" SET "room_type" = CASE WHEN "single_room" THEN 'single' ELSE 'twin' END;--> statement-breakpoint
ALTER TABLE "tms_passengers" FORCE ROW LEVEL SECURITY;
