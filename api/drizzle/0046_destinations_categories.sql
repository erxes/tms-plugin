CREATE TABLE "tms_destinations" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"image_id" text,
	"active" boolean DEFAULT true NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "tms_destinations_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "tms_tour_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"image_id" text,
	"active" boolean DEFAULT true NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "tms_tour_categories_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "tms_destinations_org_name_key" ON "tms_destinations" USING btree ("org_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "tms_tour_categories_org_name_key" ON "tms_tour_categories" USING btree ("org_id",lower("name"));--> statement-breakpoint
-- Every name tours already use becomes a record, one per organisation, ignoring case, made by
-- whoever made the first tour with it.
ALTER TABLE "tms_tours" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
INSERT INTO "tms_destinations" ("id", "org_id", "name", "created_by")
SELECT gen_random_uuid()::text, "org_id", min("place"), (array_agg("created_by" ORDER BY "created_at"))[1]
FROM (
  SELECT "org_id", "created_by", "created_at", trim(unnest("destinations")) AS "place" FROM "tms_tours"
) AS "used"
WHERE "place" <> ''
GROUP BY "org_id", lower("place");--> statement-breakpoint
INSERT INTO "tms_tour_categories" ("id", "org_id", "name", "created_by")
SELECT gen_random_uuid()::text, "org_id", min(trim("category")), (array_agg("created_by" ORDER BY "created_at"))[1]
FROM "tms_tours"
WHERE trim("category") <> ''
GROUP BY "org_id", lower(trim("category"));--> statement-breakpoint
ALTER TABLE "tms_tours" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_destinations');--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_tour_categories');
