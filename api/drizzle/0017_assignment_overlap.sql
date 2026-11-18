-- Drizzle can't declare an exclusion constraint. Two windows of one resource never overlap while
-- both hold it; a cancelled departure's assignments (freed_at set) stay as history. btree_gist,
-- which lets the constraint compare text with =, is core's (packages/db/drizzle/0085_btree_gist.sql).
-- Checked at commit, so moving a departure's assignments one by one may pass through an overlap.
ALTER TABLE "tms_assignments" ADD CONSTRAINT "tms_assignments_no_overlap" EXCLUDE USING gist (
  "org_id" WITH =,
  "resource_id" WITH =,
  tstzrange("starts_at", "ends_at") WITH &&
) WHERE ("freed_at" IS NULL) DEFERRABLE INITIALLY DEFERRED;
