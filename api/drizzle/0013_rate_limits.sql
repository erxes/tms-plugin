CREATE UNLOGGED TABLE "tms_rate_limits" (
	"org_id" text NOT NULL,
	"key" text NOT NULL,
	"points" integer NOT NULL,
	"window_ends" timestamp with time zone NOT NULL,
	CONSTRAINT "tms_rate_limits_pkey" PRIMARY KEY("org_id","key")
);
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_rate_limits');
