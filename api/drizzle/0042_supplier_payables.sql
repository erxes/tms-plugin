CREATE TABLE "tms_supplier_payable_payments" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payable_id" text NOT NULL,
	"amount" bigint NOT NULL,
	"exchange_rate" numeric(18, 8) NOT NULL,
	"paid_on" date NOT NULL,
	"method" text NOT NULL,
	"reference" text NOT NULL,
	"evidence_file_id" text,
	"created_by" text NOT NULL,
	"request_hash" text NOT NULL,
	CONSTRAINT "tms_supplier_payable_payments_amount_check" CHECK ("tms_supplier_payable_payments"."amount" > 0 and "tms_supplier_payable_payments"."exchange_rate" > 0),
	CONSTRAINT "tms_supplier_payable_payments_method_check" CHECK ("tms_supplier_payable_payments"."method" in ('bank_transfer','cash'))
);
--> statement-breakpoint
CREATE TABLE "tms_supplier_payables" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"commitment_id" text NOT NULL,
	"commitment_version" integer NOT NULL,
	"departure_id" text NOT NULL,
	"supplier_id" text NOT NULL,
	"currency" text NOT NULL,
	"tour_currency" text NOT NULL,
	"amount" bigint NOT NULL,
	"exchange_rate" numeric(18, 8) NOT NULL,
	"due_date" date NOT NULL,
	"invoice_reference" text NOT NULL,
	"evidence_file_id" text,
	"state" text DEFAULT 'draft' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"reason" text,
	"created_by" text NOT NULL,
	"request_hash" text NOT NULL,
	"last_transition_id" text,
	"last_transition_hash" text,
	CONSTRAINT "tms_supplier_payables_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "tms_supplier_payables_amount_check" CHECK ("tms_supplier_payables"."amount" > 0 and "tms_supplier_payables"."exchange_rate" > 0
    and ("tms_supplier_payables"."currency" <> "tms_supplier_payables"."tour_currency" or "tms_supplier_payables"."exchange_rate" = 1)),
	CONSTRAINT "tms_supplier_payables_state_check" CHECK ("tms_supplier_payables"."state" in ('draft','approved','disputed','cancelled'))
);
--> statement-breakpoint
ALTER TABLE "tms_supplier_payable_payments" ADD CONSTRAINT "tms_supplier_payable_payments_payable_fk" FOREIGN KEY ("org_id","payable_id") REFERENCES "public"."tms_supplier_payables"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_supplier_payables" ADD CONSTRAINT "tms_supplier_payables_commitment_fk" FOREIGN KEY ("org_id","commitment_id") REFERENCES "public"."tms_supplier_commitments"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_supplier_payables" ADD CONSTRAINT "tms_supplier_payables_departure_fk" FOREIGN KEY ("org_id","departure_id") REFERENCES "public"."tms_departures"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_supplier_payables" ADD CONSTRAINT "tms_supplier_payables_supplier_fk" FOREIGN KEY ("org_id","supplier_id") REFERENCES "public"."tms_suppliers"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tms_supplier_payable_payments_reference_key" ON "tms_supplier_payable_payments" USING btree ("org_id","payable_id",lower("reference"));--> statement-breakpoint
CREATE UNIQUE INDEX "tms_supplier_payables_open_commitment_key" ON "tms_supplier_payables" USING btree ("org_id","commitment_id") WHERE "tms_supplier_payables"."state" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "tms_supplier_payables_departure_idx" ON "tms_supplier_payables" USING btree ("org_id","departure_id","due_date");
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_supplier_payables');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_supplier_payable_payments');
--> statement-breakpoint
CREATE FUNCTION tms_guard_supplier_payable_payment() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  payable public.tms_supplier_payables%ROWTYPE;
  paid bigint;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Supplier payments are append-only' USING ERRCODE = '23514';
  END IF;

  -- Write the shared row so older repeatable-read snapshots cannot take the same balance.
  UPDATE public.tms_supplier_payables SET version = version
    WHERE org_id = NEW.org_id AND id = NEW.payable_id RETURNING * INTO payable;
  IF NOT FOUND OR payable.state <> 'approved' OR
     (payable.currency = payable.tour_currency AND NEW.exchange_rate <> 1) THEN
    RAISE EXCEPTION 'Supplier payment requires an approved payable and compatible exchange rate'
      USING ERRCODE = '23514';
  END IF;

  SELECT coalesce(sum(amount), 0) INTO paid FROM public.tms_supplier_payable_payments
    WHERE org_id = NEW.org_id AND payable_id = NEW.payable_id;
  IF NEW.amount > payable.amount - paid THEN
    RAISE EXCEPTION 'Supplier payment exceeds balance' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tms_supplier_payable_payment_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.tms_supplier_payable_payments
FOR EACH ROW EXECUTE FUNCTION tms_guard_supplier_payable_payment();

--> statement-breakpoint
CREATE FUNCTION tms_guard_supplier_payable_cancellation() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.state = 'cancelled' AND OLD.state <> 'cancelled' AND EXISTS (
    SELECT 1 FROM public.tms_supplier_payable_payments
    WHERE org_id = OLD.org_id AND payable_id = OLD.id
  ) THEN
    RAISE EXCEPTION 'An already paid supplier obligation cannot be cancelled' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tms_supplier_payable_cancellation_guard
BEFORE UPDATE OF state ON public.tms_supplier_payables
FOR EACH ROW EXECUTE FUNCTION tms_guard_supplier_payable_cancellation();
