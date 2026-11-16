CREATE TABLE "tms_properties" (
	"org_id" text NOT NULL,
	"record_type" text NOT NULL,
	"record_id" text NOT NULL,
	"values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tms_properties_pkey" PRIMARY KEY("org_id","record_type","record_id")
);
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_properties');
