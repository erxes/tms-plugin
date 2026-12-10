CREATE TABLE "tms_supplier_commitment_history" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"commitment_id" text NOT NULL,
	"version" integer NOT NULL,
	"request_id" text NOT NULL,
	"request_hash" text NOT NULL,
	"action" text NOT NULL,
	"actor_user_id" text NOT NULL,
	"reason" text,
	"terms" jsonb NOT NULL,
	CONSTRAINT "tms_supplier_commitment_history_version_key" UNIQUE("org_id","commitment_id","version"),
	CONSTRAINT "tms_supplier_commitment_history_request_key" UNIQUE("org_id","commitment_id","request_id")
);
--> statement-breakpoint
CREATE TABLE "tms_supplier_commitments" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"departure_id" text NOT NULL,
	"quotation_id" text,
	"source_key" text,
	"supplier_id" text,
	"service_id" text,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"unit" text NOT NULL,
	"quantity" numeric(14, 3),
	"confirmed_quantity" numeric(14, 3),
	"required" boolean DEFAULT false NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"start_time" text,
	"end_time" text,
	"confirm_by" date,
	"cancel_by" date,
	"reference" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"evidence_file_id" text,
	"agreed_amount" bigint,
	"agreed_currency" text,
	"status" text DEFAULT 'planned' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "tms_supplier_commitments_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "tms_supplier_commitments_source_key" UNIQUE("org_id","departure_id","quotation_id","source_key"),
	CONSTRAINT "tms_supplier_commitments_terms_check" CHECK (
      "tms_supplier_commitments"."start_date" <= "tms_supplier_commitments"."end_date"
      and (("tms_supplier_commitments"."start_time" is null and "tms_supplier_commitments"."end_time" is null)
        or ("tms_supplier_commitments"."start_time" is not null and "tms_supplier_commitments"."end_time" is not null
          and ("tms_supplier_commitments"."start_date", "tms_supplier_commitments"."start_time") < ("tms_supplier_commitments"."end_date", "tms_supplier_commitments"."end_time")))
      and (("tms_supplier_commitments"."agreed_amount" is null) = ("tms_supplier_commitments"."agreed_currency" is null))
      and (("tms_supplier_commitments"."quotation_id" is null) = ("tms_supplier_commitments"."source_key" is null))
      and ("tms_supplier_commitments"."service_id" is null or "tms_supplier_commitments"."supplier_id" is not null)
      and "tms_supplier_commitments"."agreed_amount" >= 0 and "tms_supplier_commitments"."quantity" > 0 and "tms_supplier_commitments"."confirmed_quantity" > 0
      and (("tms_supplier_commitments"."status" = 'confirmed') = ("tms_supplier_commitments"."confirmed_quantity" is not null))
    )
);
--> statement-breakpoint
ALTER TABLE "tms_supplier_commitment_history" ADD CONSTRAINT "tms_supplier_commitment_history_commitment_fk" FOREIGN KEY ("org_id","commitment_id") REFERENCES "public"."tms_supplier_commitments"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_supplier_commitments" ADD CONSTRAINT "tms_supplier_commitments_departure_fk" FOREIGN KEY ("org_id","departure_id") REFERENCES "public"."tms_departures"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_supplier_commitments" ADD CONSTRAINT "tms_supplier_commitments_quotation_fk" FOREIGN KEY ("org_id","quotation_id") REFERENCES "public"."tms_quotations"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_supplier_commitments" ADD CONSTRAINT "tms_supplier_commitments_supplier_fk" FOREIGN KEY ("org_id","supplier_id") REFERENCES "public"."tms_suppliers"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_supplier_commitments" ADD CONSTRAINT "tms_supplier_commitments_service_fk" FOREIGN KEY ("org_id","service_id") REFERENCES "public"."tms_supplier_services"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tms_supplier_commitments_org_departure_idx" ON "tms_supplier_commitments" USING btree ("org_id","departure_id");--> statement-breakpoint
CREATE INDEX "tms_supplier_commitments_org_supplier_idx" ON "tms_supplier_commitments" USING btree ("org_id","supplier_id");--> statement-breakpoint
CREATE INDEX "tms_supplier_commitments_org_service_idx" ON "tms_supplier_commitments" USING btree ("org_id","service_id","start_date");
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_supplier_commitments');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_supplier_commitment_history');
