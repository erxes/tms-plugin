CREATE TABLE "tms_refund_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"booking_id" text NOT NULL,
	"payment_id" text NOT NULL,
	"request_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"amount" bigint NOT NULL,
	"manual" boolean NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	CONSTRAINT "tms_refund_attempts_org_request_key" UNIQUE("org_id","request_key"),
	CONSTRAINT "tms_refund_attempts_amount_check" CHECK ("tms_refund_attempts"."amount" > 0),
	CONSTRAINT "tms_refund_attempts_status_check" CHECK ("tms_refund_attempts"."status" in ('pending', 'uncertain', 'succeeded', 'rejected'))
);
--> statement-breakpoint
ALTER TABLE "tms_payments" ADD CONSTRAINT "tms_payments_org_booking_id_key" UNIQUE("org_id","booking_id","id");
--> statement-breakpoint
ALTER TABLE "tms_refund_attempts" ADD CONSTRAINT "tms_refund_attempts_payment_fk" FOREIGN KEY ("org_id","booking_id","payment_id") REFERENCES "public"."tms_payments"("org_id","booking_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "tms_refund_attempts_one_active_key" ON "tms_refund_attempts" USING btree ("org_id","booking_id") WHERE "tms_refund_attempts"."status" in ('pending', 'uncertain');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_refund_attempts');
