CREATE TABLE "tms_addon_library" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"unit" text DEFAULT 'per_passenger' NOT NULL,
	"price" bigint NOT NULL,
	"currency" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "tms_addon_library_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "tms_addon_library_price_check" CHECK ("tms_addon_library"."price" >= 0)
);
--> statement-breakpoint
CREATE INDEX "tms_addon_library_org_created_idx" ON "tms_addon_library" USING btree ("org_id","created_at","id");
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_addon_library');
