CREATE TABLE "tms_payment_dues" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"booking_id" text NOT NULL,
	"kind" text NOT NULL,
	"due_date" date NOT NULL,
	"amount" bigint NOT NULL,
	CONSTRAINT "tms_payment_dues_amount_check" CHECK ("tms_payment_dues"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "tms_channels" ADD COLUMN "payment_terms" jsonb;--> statement-breakpoint
ALTER TABLE "tms_settings" ADD COLUMN "payment_terms" jsonb DEFAULT '{"depositKind":"percent","deposit":0,"balanceDaysBefore":0,"installments":0}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_settings" ADD COLUMN "cancel_unpaid_after_days" integer;--> statement-breakpoint
ALTER TABLE "tms_tours" ADD COLUMN "payment_terms" jsonb;--> statement-breakpoint
ALTER TABLE "tms_payment_dues" ADD CONSTRAINT "tms_payment_dues_booking_fk" FOREIGN KEY ("org_id","booking_id") REFERENCES "public"."tms_bookings"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tms_payment_dues_org_booking_idx" ON "tms_payment_dues" USING btree ("org_id","booking_id","due_date");--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_payment_dues');--> statement-breakpoint
ALTER TABLE "tms_settings" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "tms_settings"
SET "payment_terms" = jsonb_build_object(
  'depositKind', 'percent',
  'deposit', "deposit_percent",
  'balanceDaysBefore', 0,
  'installments', 0
);--> statement-breakpoint
ALTER TABLE "tms_settings" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tms_bookings" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tms_departures" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tms_payment_dues" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
INSERT INTO "tms_payment_dues" ("id", "org_id", "booking_id", "kind", "due_date", "amount")
SELECT gen_random_uuid()::text, b."org_id", b."id", 'deposit', b."created_at"::date, b."deposit_amount"
FROM "tms_bookings" b
WHERE b."status" <> 'cancelled' AND b."deposit_amount" > 0 AND b."deposit_amount" < b."total_amount";--> statement-breakpoint
INSERT INTO "tms_payment_dues" ("id", "org_id", "booking_id", "kind", "due_date", "amount")
SELECT gen_random_uuid()::text, b."org_id", b."id", 'balance',
  CASE WHEN b."deposit_amount" >= b."total_amount" THEN b."created_at"::date ELSE greatest(d."start_date", b."created_at"::date + 1) END,
  b."total_amount" - CASE WHEN b."deposit_amount" < b."total_amount" THEN b."deposit_amount" ELSE 0 END
FROM "tms_bookings" b
JOIN "tms_departures" d ON d."org_id" = b."org_id" AND d."id" = b."departure_id"
WHERE b."status" <> 'cancelled' AND b."total_amount" > 0;--> statement-breakpoint
ALTER TABLE "tms_payment_dues" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tms_departures" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tms_bookings" FORCE ROW LEVEL SECURITY;
