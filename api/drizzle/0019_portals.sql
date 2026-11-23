-- Channels run core portals instead of websites, and their sites call with core customer keys:
-- each channel keeps what its live keys could do as the portal's scopes, then the keys go.
ALTER TABLE "tms_channels" RENAME COLUMN "website_id" TO "portal_id";--> statement-breakpoint
ALTER INDEX "tms_channels_org_website_key" RENAME TO "tms_channels_org_portal_key";--> statement-breakpoint
ALTER TABLE "tms_channels" ADD COLUMN "portal_scopes" text[] DEFAULT '{catalog:read}' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_channels" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tms_api_keys" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "tms_channels" AS c SET "portal_scopes" = k.scopes
FROM (
  SELECT "org_id", "channel_id", array_agg(DISTINCT s ORDER BY s) AS scopes
  FROM "tms_api_keys", unnest("scopes") AS s
  WHERE "revoked_at" IS NULL AND ("expires_at" IS NULL OR "expires_at" > now())
  GROUP BY "org_id", "channel_id"
) AS k
WHERE c."org_id" = k."org_id" AND c."id" = k."channel_id";--> statement-breakpoint
ALTER TABLE "tms_channels" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "tms_api_keys";
