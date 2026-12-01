CREATE TABLE "tms_waitlist" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"departure_id" text NOT NULL,
	"customer_id" text NOT NULL,
	"channel_id" text,
	"seats" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"hold_id" text,
	"booking_id" text,
	"idempotency_key" text,
	"created_by" text NOT NULL,
	CONSTRAINT "tms_waitlist_seats_check" CHECK ("tms_waitlist"."seats" between 1 and 500)
);
--> statement-breakpoint
ALTER TABLE "tms_settings" ADD COLUMN "waitlist_auto_offer" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_settings" ADD COLUMN "waitlist_offer_hours" integer DEFAULT 24 NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_waitlist" ADD CONSTRAINT "tms_waitlist_departure_fk" FOREIGN KEY ("org_id","departure_id") REFERENCES "public"."tms_departures"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_waitlist" ADD CONSTRAINT "tms_waitlist_channel_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."tms_channels"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_waitlist" ADD CONSTRAINT "tms_waitlist_hold_fk" FOREIGN KEY ("org_id","hold_id") REFERENCES "public"."tms_holds"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_waitlist" ADD CONSTRAINT "tms_waitlist_booking_fk" FOREIGN KEY ("org_id","booking_id") REFERENCES "public"."tms_bookings"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tms_waitlist_org_departure_idx" ON "tms_waitlist" USING btree ("org_id","departure_id","status","created_at");--> statement-breakpoint
CREATE INDEX "tms_waitlist_org_customer_idx" ON "tms_waitlist" USING btree ("org_id","customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tms_waitlist_org_hold_key" ON "tms_waitlist" USING btree ("org_id","hold_id") WHERE "tms_waitlist"."hold_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "tms_waitlist_org_idempotency_key" ON "tms_waitlist" USING btree ("org_id","idempotency_key") WHERE "tms_waitlist"."idempotency_key" is not null;--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_waitlist');
