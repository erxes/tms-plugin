CREATE TABLE "tms_translations" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"object_type" text NOT NULL,
	"object_id" text NOT NULL,
	"language" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"category" text DEFAULT '' NOT NULL,
	"destination" text DEFAULT '' NOT NULL,
	"tour_type" text DEFAULT '' NOT NULL,
	"difficulty" text DEFAULT '' NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"accommodation" text DEFAULT '' NOT NULL,
	"transport" text DEFAULT '' NOT NULL,
	"included" text[] DEFAULT '{}'::text[] NOT NULL,
	"excluded" text[] DEFAULT '{}'::text[] NOT NULL,
	"activities" text[] DEFAULT '{}'::text[] NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tms_settings" ADD COLUMN "languages" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tms_translations_org_object_language_key" ON "tms_translations" USING btree ("org_id","object_type","object_id","language");--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_translations');
