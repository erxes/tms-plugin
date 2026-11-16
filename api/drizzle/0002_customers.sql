CREATE TABLE "tms_customers" (
	"org_id" text NOT NULL,
	"customer_id" text NOT NULL,
	"first_name" text DEFAULT '' NOT NULL,
	"last_name" text DEFAULT '' NOT NULL,
	"phone" text,
	"email" text,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"birth_date" date,
	"nationality" text DEFAULT '' NOT NULL,
	"document_type" text DEFAULT '' NOT NULL,
	"document_number" text DEFAULT '' NOT NULL,
	"document_expiry" date,
	"emergency_contact" text DEFAULT '' NOT NULL,
	"dietary_requirements" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tms_customers_pkey" PRIMARY KEY("org_id","customer_id")
);
--> statement-breakpoint
ALTER TABLE "tms_passengers" ALTER COLUMN "first_name" SET DEFAULT '';--> statement-breakpoint
CREATE INDEX "tms_customers_org_name_idx" ON "tms_customers" USING btree ("org_id","last_name","first_name");--> statement-breakpoint
CREATE INDEX "tms_customers_org_document_idx" ON "tms_customers" USING btree ("org_id","document_number");--> statement-breakpoint
CREATE INDEX "tms_passengers_org_customer_idx" ON "tms_passengers" USING btree ("org_id","customer_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_customers');
