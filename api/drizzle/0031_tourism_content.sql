-- The public and integration journals share a prefix and diverge after it.
-- Existing ledgers are append-only. Keep data on either line, including published itinerary photos.
ALTER TABLE "tms_itineraries" ADD COLUMN IF NOT EXISTS "cover_image_id" text;--> statement-breakpoint
ALTER TABLE "tms_itinerary_days" ADD COLUMN IF NOT EXISTS "image_ids" text[] DEFAULT '{}'::text[] NOT NULL;
--> statement-breakpoint
-- A tour's market, scheduling and pricing mode, and published itineraries that never change.
-- The line that had its own 0019–0021 has all of this already: every step checks first (IF NOT
-- EXISTS, a duplicate constraint is passed over, OR REPLACE), so there it changes nothing.
ALTER TABLE "tms_tours" ADD COLUMN IF NOT EXISTS "market" text;--> statement-breakpoint
ALTER TABLE "tms_tours" ADD COLUMN IF NOT EXISTS "scheduling" text DEFAULT 'scheduled' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_tours" ADD COLUMN IF NOT EXISTS "pricing_mode" text DEFAULT 'per_person' NOT NULL;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_tours" ADD CONSTRAINT "tms_tours_market_check" CHECK ("tms_tours"."market" is null or "tms_tours"."market" in ('inbound', 'outbound', 'domestic'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_tours" ADD CONSTRAINT "tms_tours_scheduling_check" CHECK ("tms_tours"."scheduling" in ('scheduled', 'on_request'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_tours" ADD CONSTRAINT "tms_tours_pricing_mode_check" CHECK ("tms_tours"."pricing_mode" in ('per_person', 'per_group', 'on_request'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
-- A published itinerary never changes: departures and bookings run the version they were sold
-- with. The API edits only drafts (modules/tours/itineraries.ts); these refuse any other write to
-- a published version or its days. Deleting a whole itinerary (its tour's cascade) still works,
-- and so does pointing a day at the supplier another was merged into (modules/suppliers/sync.ts).
CREATE OR REPLACE FUNCTION tms_itinerary_published_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.status = 'published' THEN
    RAISE EXCEPTION 'Itinerary % is published and never changes', OLD.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'tms_itineraries_published';
  END IF;

  RETURN NEW;
END $$;--> statement-breakpoint
CREATE OR REPLACE TRIGGER tms_itineraries_published_guard BEFORE UPDATE ON tms_itineraries
  FOR EACH ROW EXECUTE FUNCTION tms_itinerary_published_guard();--> statement-breakpoint
CREATE OR REPLACE FUNCTION tms_itinerary_days_published_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE'
    AND to_jsonb(NEW) - 'supplier_id' - 'updated_at' = to_jsonb(OLD) - 'supplier_id' - 'updated_at' THEN
    RETURN NEW;
  END IF;

  IF (TG_OP <> 'INSERT' AND EXISTS (
        SELECT 1 FROM tms_itineraries i
        WHERE i.org_id = OLD.org_id AND i.id = OLD.itinerary_id AND i.status = 'published'))
    OR (TG_OP <> 'DELETE' AND EXISTS (
        SELECT 1 FROM tms_itineraries i
        WHERE i.org_id = NEW.org_id AND i.id = NEW.itinerary_id AND i.status = 'published')) THEN
    RAISE EXCEPTION 'The days of a published itinerary never change'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'tms_itineraries_published';
  END IF;

  RETURN COALESCE(NEW, OLD);
END $$;--> statement-breakpoint
CREATE OR REPLACE TRIGGER tms_itinerary_days_published_guard BEFORE INSERT OR UPDATE OR DELETE ON tms_itinerary_days
  FOR EACH ROW EXECUTE FUNCTION tms_itinerary_days_published_guard();
--> statement-breakpoint
-- Travellers who are not core customers, and infants who may sit on a lap. The line that had its
-- own 0023–0024 has all of this already: every step checks first or replaces what is there.
ALTER TABLE "tms_passengers" ADD COLUMN IF NOT EXISTS "traveller_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_passengers" ADD COLUMN IF NOT EXISTS "takes_seat" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_settings" ADD COLUMN IF NOT EXISTS "infants_take_seats" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- The seat rule's second layer (0013) counts the passengers who take a seat. Every row before
-- this one takes a seat, so no departure's count changes.
CREATE OR REPLACE FUNCTION tms_departure_seats_check() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  target text;
  seats integer;
  taken bigint;
BEGIN
  IF TG_TABLE_NAME = 'tms_departures' THEN
    target := NEW.id;
  ELSIF TG_TABLE_NAME = 'tms_passengers' THEN
    SELECT b.departure_id INTO target FROM tms_bookings b
      WHERE b.id = NEW.booking_id AND b.status IN ('confirmed', 'in_progress', 'completed', 'no_show');
  ELSE
    target := NEW.departure_id;
  END IF;

  IF target IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT d.capacity INTO seats FROM tms_departures d WHERE d.id = target FOR UPDATE;

  SELECT
    (SELECT count(*) FROM tms_passengers p JOIN tms_bookings b ON b.id = p.booking_id
      WHERE b.departure_id = target AND p.takes_seat
        AND b.status IN ('confirmed', 'in_progress', 'completed', 'no_show'))
    + (SELECT coalesce(sum(h.seats), 0) FROM tms_holds h
      WHERE h.departure_id = target AND h.status = 'active' AND h.expires_at > now())
  INTO taken;

  IF taken > seats THEN
    RAISE EXCEPTION 'Departure % would have % seats taken of its %', target, taken, seats
      USING ERRCODE = 'check_violation', CONSTRAINT = 'tms_departures_seat_count';
  END IF;

  RETURN NULL;
END $$;--> statement-breakpoint
-- A constraint trigger has no OR REPLACE: it is dropped and made again in this transaction, now
-- also when a passenger's seat changes.
DROP TRIGGER IF EXISTS tms_passengers_seat_count ON tms_passengers;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER tms_passengers_seat_count AFTER INSERT OR UPDATE OF booking_id, takes_seat ON tms_passengers
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  EXECUTE FUNCTION tms_departure_seats_check();
--> statement-breakpoint
-- Enquiries for tailor-made trips, their quotations, and private trips booked from one. The line
-- that had its own 0022–0023 has all of this already: every step checks first or replaces what
-- is there. A quotation line's rate and converted cost stay empty until a member gives the rate
-- (0023 there).
CREATE TABLE IF NOT EXISTS "tms_enquiries" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" integer NOT NULL,
	"customer_id" text NOT NULL,
	"company_id" text,
	"contact_name" text DEFAULT '' NOT NULL,
	"market" text NOT NULL,
	"destinations" text[] DEFAULT '{}'::text[] NOT NULL,
	"travel_from" date,
	"travel_until" date,
	"flexible_dates" boolean DEFAULT false NOT NULL,
	"duration_days" integer,
	"adults" integer DEFAULT 1 NOT NULL,
	"children" integer DEFAULT 0 NOT NULL,
	"infants" integer DEFAULT 0 NOT NULL,
	"accommodation" text DEFAULT '' NOT NULL,
	"transport" text DEFAULT '' NOT NULL,
	"guide_needed" boolean DEFAULT false NOT NULL,
	"guide_languages" text[] DEFAULT '{}'::text[] NOT NULL,
	"budget" bigint,
	"budget_currency" text,
	"special_requests" text DEFAULT '' NOT NULL,
	"tour_id" text,
	"assigned_to" text,
	"status" text DEFAULT 'new' NOT NULL,
	"lost_reason" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "tms_enquiries_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "tms_enquiries_travellers_check" CHECK ("tms_enquiries"."adults" >= 0 and "tms_enquiries"."children" >= 0 and "tms_enquiries"."infants" >= 0 and "tms_enquiries"."adults" + "tms_enquiries"."children" + "tms_enquiries"."infants" > 0),
	CONSTRAINT "tms_enquiries_dates_check" CHECK ("tms_enquiries"."travel_until" is null or "tms_enquiries"."travel_from" is null or "tms_enquiries"."travel_until" >= "tms_enquiries"."travel_from"),
	CONSTRAINT "tms_enquiries_budget_check" CHECK ("tms_enquiries"."budget" is null or ("tms_enquiries"."budget" >= 0 and "tms_enquiries"."budget_currency" is not null))
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "tms_quotation_lines" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"quotation_id" text NOT NULL,
	"position" integer NOT NULL,
	"kind" text NOT NULL,
	"supplier_id" text,
	"service_id" text,
	"day_number" integer,
	"description" text DEFAULT '' NOT NULL,
	"quantity" numeric(14, 3) NOT NULL,
	"unit_cost" bigint NOT NULL,
	"currency" text NOT NULL,
	"exchange_rate" numeric(18, 8),
	"cost_in_selling" bigint,
	CONSTRAINT "tms_quotation_lines_amounts_check" CHECK ("tms_quotation_lines"."quantity" > 0 and "tms_quotation_lines"."unit_cost" >= 0 and "tms_quotation_lines"."exchange_rate" > 0 and "tms_quotation_lines"."cost_in_selling" >= 0)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "tms_quotations" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"enquiry_id" text NOT NULL,
	"option" integer NOT NULL,
	"version" integer NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"currency" text NOT NULL,
	"valid_until" date,
	"adults" integer NOT NULL,
	"children" integer DEFAULT 0 NOT NULL,
	"infants" integer DEFAULT 0 NOT NULL,
	"markup_percent" numeric(7, 2) DEFAULT '0' NOT NULL,
	"days" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"included" text[] DEFAULT '{}'::text[] NOT NULL,
	"excluded" text[] DEFAULT '{}'::text[] NOT NULL,
	"internal_notes" text DEFAULT '' NOT NULL,
	"customer_notes" text DEFAULT '' NOT NULL,
	"cost_total" bigint DEFAULT 0 NOT NULL,
	"selling_total" bigint DEFAULT 0 NOT NULL,
	"issued_at" timestamp with time zone,
	"issued_by" text,
	"decided_at" timestamp with time zone,
	"decided_by" text,
	"decline_reason" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "tms_quotations_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "tms_quotations_travellers_check" CHECK ("tms_quotations"."adults" >= 0 and "tms_quotations"."children" >= 0 and "tms_quotations"."infants" >= 0 and "tms_quotations"."adults" + "tms_quotations"."children" + "tms_quotations"."infants" > 0),
	CONSTRAINT "tms_quotations_amounts_check" CHECK ("tms_quotations"."cost_total" >= 0 and "tms_quotations"."selling_total" >= 0 and "tms_quotations"."markup_percent" >= 0)
);--> statement-breakpoint
ALTER TABLE "tms_bookings" ADD COLUMN IF NOT EXISTS "quotation_id" text;--> statement-breakpoint
ALTER TABLE "tms_tours" ADD COLUMN IF NOT EXISTS "kind" text DEFAULT 'product' NOT NULL;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_enquiries" ADD CONSTRAINT "tms_enquiries_tour_fk" FOREIGN KEY ("org_id","tour_id") REFERENCES "public"."tms_tours"("org_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_quotation_lines" ADD CONSTRAINT "tms_quotation_lines_quotation_fk" FOREIGN KEY ("org_id","quotation_id") REFERENCES "public"."tms_quotations"("org_id","id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_quotation_lines" ADD CONSTRAINT "tms_quotation_lines_supplier_fk" FOREIGN KEY ("org_id","supplier_id") REFERENCES "public"."tms_suppliers"("org_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_quotation_lines" ADD CONSTRAINT "tms_quotation_lines_service_fk" FOREIGN KEY ("org_id","service_id") REFERENCES "public"."tms_supplier_services"("org_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_quotations" ADD CONSTRAINT "tms_quotations_enquiry_fk" FOREIGN KEY ("org_id","enquiry_id") REFERENCES "public"."tms_enquiries"("org_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_enquiries_org_number_key" ON "tms_enquiries" USING btree ("org_id","number");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tms_enquiries_org_created_idx" ON "tms_enquiries" USING btree ("org_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tms_enquiries_org_customer_idx" ON "tms_enquiries" USING btree ("org_id","customer_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tms_quotation_lines_org_quotation_idx" ON "tms_quotation_lines" USING btree ("org_id","quotation_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_quotations_org_option_version_key" ON "tms_quotations" USING btree ("org_id","enquiry_id","option","version");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_quotations_org_draft_key" ON "tms_quotations" USING btree ("org_id","enquiry_id","option") WHERE "tms_quotations"."status" = 'draft';--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_quotations_org_accepted_key" ON "tms_quotations" USING btree ("org_id","enquiry_id") WHERE "tms_quotations"."status" = 'accepted';--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_bookings" ADD CONSTRAINT "tms_bookings_quotation_fk" FOREIGN KEY ("org_id","quotation_id") REFERENCES "public"."tms_quotations"("org_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_bookings_org_quotation_key" ON "tms_bookings" USING btree ("org_id","quotation_id") WHERE "tms_bookings"."quotation_id" is not null;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_tours" ADD CONSTRAINT "tms_tours_kind_check" CHECK ("tms_tours"."kind" in ('product', 'private'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_enquiries');--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_quotations');--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_quotation_lines');--> statement-breakpoint
-- A quotation is frozen once issued: the customer was sent this content and these prices, and an
-- accepted one is what was agreed. The API edits drafts only (modules/quotations); these refuse
-- any other write. An issued quotation may only be decided (accepted, declined, expired, or not
-- selected when the customer took another option) or replaced by a later version (superseded);
-- a decided one never changes again.
CREATE OR REPLACE FUNCTION tms_quotation_frozen_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  decision text[] := ARRAY['status', 'decided_at', 'decided_by', 'decline_reason', 'updated_at'];
BEGIN
  IF OLD.status = 'draft' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'UPDATE'
    AND OLD.status = 'issued'
    AND NEW.status IN ('accepted', 'declined', 'expired', 'superseded', 'not_selected')
    AND to_jsonb(NEW) - decision = to_jsonb(OLD) - decision THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Quotation % is % and never changes', OLD.id, OLD.status
    USING ERRCODE = 'check_violation', CONSTRAINT = 'tms_quotations_frozen';
END $$;--> statement-breakpoint
CREATE OR REPLACE TRIGGER tms_quotations_frozen_guard BEFORE UPDATE OR DELETE ON tms_quotations
  FOR EACH ROW EXECUTE FUNCTION tms_quotation_frozen_guard();--> statement-breakpoint
CREATE OR REPLACE FUNCTION tms_quotation_lines_frozen_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (TG_OP <> 'INSERT' AND EXISTS (
        SELECT 1 FROM tms_quotations q
        WHERE q.org_id = OLD.org_id AND q.id = OLD.quotation_id AND q.status <> 'draft'))
    OR (TG_OP <> 'DELETE' AND EXISTS (
        SELECT 1 FROM tms_quotations q
        WHERE q.org_id = NEW.org_id AND q.id = NEW.quotation_id AND q.status <> 'draft')) THEN
    RAISE EXCEPTION 'The lines of an issued quotation never change'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'tms_quotations_frozen';
  END IF;

  RETURN COALESCE(NEW, OLD);
END $$;--> statement-breakpoint
CREATE OR REPLACE TRIGGER tms_quotation_lines_frozen_guard BEFORE INSERT OR UPDATE OR DELETE ON tms_quotation_lines
  FOR EACH ROW EXECUTE FUNCTION tms_quotation_lines_frozen_guard();
--> statement-breakpoint
-- A tour's words in Mongolian and English, its pictures and its days' pictures (files in core),
-- and the revisions the public read. The line that had its own 0025 has all of this already:
-- every step checks first or replaces what is there.
CREATE TABLE IF NOT EXISTS "tms_itinerary_day_media" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"itinerary_id" text NOT NULL,
	"day_number" integer NOT NULL,
	"file_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"content_type" text NOT NULL,
	"alt_mn" text DEFAULT '' NOT NULL,
	"alt_en" text DEFAULT '' NOT NULL,
	"caption_mn" text DEFAULT '' NOT NULL,
	"caption_en" text DEFAULT '' NOT NULL,
	"decorative" boolean DEFAULT false NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "tms_itinerary_day_media_day_check" CHECK ("tms_itinerary_day_media"."day_number" >= 1)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "tms_tour_media" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"tour_id" text NOT NULL,
	"role" text DEFAULT 'gallery' NOT NULL,
	"file_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"content_type" text NOT NULL,
	"alt_mn" text DEFAULT '' NOT NULL,
	"alt_en" text DEFAULT '' NOT NULL,
	"caption_mn" text DEFAULT '' NOT NULL,
	"caption_en" text DEFAULT '' NOT NULL,
	"decorative" boolean DEFAULT false NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "tms_tour_media_role_check" CHECK ("tms_tour_media"."role" in ('cover', 'gallery'))
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "tms_tour_revisions" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"tour_id" text NOT NULL,
	"version" integer NOT NULL,
	"content" jsonb NOT NULL,
	"itinerary_id" text,
	"published_by" text NOT NULL,
	CONSTRAINT "tms_tour_revisions_version_check" CHECK ("tms_tour_revisions"."version" >= 1)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "tms_tour_translations" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"tour_id" text NOT NULL,
	"language" text NOT NULL,
	"name" text,
	"summary" text,
	"description" text,
	"highlights" text[],
	"included" text[],
	"excluded" text[],
	"important_info" text,
	"terms" text,
	"seo_title" text,
	"seo_description" text,
	"created_by" text NOT NULL,
	CONSTRAINT "tms_tour_translations_language_check" CHECK ("tms_tour_translations"."language" in ('mn', 'en'))
);--> statement-breakpoint
ALTER TABLE "tms_settings" ADD COLUMN IF NOT EXISTS "content_language" text DEFAULT 'mn' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_tours" ADD COLUMN IF NOT EXISTS "content_language" text DEFAULT 'mn' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_tours" ADD COLUMN IF NOT EXISTS "summary" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_tours" ADD COLUMN IF NOT EXISTS "highlights" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_tours" ADD COLUMN IF NOT EXISTS "important_info" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_tours" ADD COLUMN IF NOT EXISTS "terms" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_tours" ADD COLUMN IF NOT EXISTS "seo_title" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_tours" ADD COLUMN IF NOT EXISTS "seo_description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_tours" ADD COLUMN IF NOT EXISTS "destinations" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_itinerary_day_media" ADD CONSTRAINT "tms_itinerary_day_media_itinerary_fk" FOREIGN KEY ("org_id","itinerary_id") REFERENCES "public"."tms_itineraries"("org_id","id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_tour_media" ADD CONSTRAINT "tms_tour_media_tour_fk" FOREIGN KEY ("org_id","tour_id") REFERENCES "public"."tms_tours"("org_id","id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_tour_revisions" ADD CONSTRAINT "tms_tour_revisions_tour_fk" FOREIGN KEY ("org_id","tour_id") REFERENCES "public"."tms_tours"("org_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_tour_revisions" ADD CONSTRAINT "tms_tour_revisions_itinerary_fk" FOREIGN KEY ("org_id","itinerary_id") REFERENCES "public"."tms_itineraries"("org_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_tour_translations" ADD CONSTRAINT "tms_tour_translations_tour_fk" FOREIGN KEY ("org_id","tour_id") REFERENCES "public"."tms_tours"("org_id","id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_itinerary_day_media_org_day_file_key" ON "tms_itinerary_day_media" USING btree ("org_id","itinerary_id","day_number","file_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tms_itinerary_day_media_org_file_idx" ON "tms_itinerary_day_media" USING btree ("org_id","file_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_tour_media_org_tour_file_key" ON "tms_tour_media" USING btree ("org_id","tour_id","file_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_tour_media_org_tour_cover_key" ON "tms_tour_media" USING btree ("org_id","tour_id") WHERE "tms_tour_media"."role" = 'cover';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tms_tour_media_org_file_idx" ON "tms_tour_media" USING btree ("org_id","file_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_tour_revisions_org_tour_version_key" ON "tms_tour_revisions" USING btree ("org_id","tour_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_tour_translations_org_tour_language_key" ON "tms_tour_translations" USING btree ("org_id","tour_id","language");--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_tours" ADD CONSTRAINT "tms_tours_content_language_check" CHECK ("tms_tours"."content_language" in ('mn', 'en'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_tour_translations');--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_tour_media');--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_itinerary_day_media');--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_tour_revisions');--> statement-breakpoint
-- A published itinerary's day pictures never change, as its days never do (0024).
CREATE OR REPLACE FUNCTION tms_itinerary_day_media_published_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (TG_OP <> 'INSERT' AND EXISTS (
        SELECT 1 FROM tms_itineraries i
        WHERE i.org_id = OLD.org_id AND i.id = OLD.itinerary_id AND i.status = 'published'))
    OR (TG_OP <> 'DELETE' AND EXISTS (
        SELECT 1 FROM tms_itineraries i
        WHERE i.org_id = NEW.org_id AND i.id = NEW.itinerary_id AND i.status = 'published')) THEN
    RAISE EXCEPTION 'The pictures of a published itinerary never change'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'tms_itineraries_published';
  END IF;

  RETURN COALESCE(NEW, OLD);
END $$;--> statement-breakpoint
CREATE OR REPLACE TRIGGER tms_itinerary_day_media_published_guard BEFORE INSERT OR UPDATE OR DELETE ON tms_itinerary_day_media
  FOR EACH ROW EXECUTE FUNCTION tms_itinerary_day_media_published_guard();--> statement-breakpoint
-- A published revision is what the public read: it is kept as it was, for reference.
CREATE OR REPLACE FUNCTION tms_tour_revisions_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'Tour revision % is published and never changes', OLD.id
    USING ERRCODE = 'check_violation', CONSTRAINT = 'tms_tour_revisions_published';
END $$;--> statement-breakpoint
CREATE OR REPLACE TRIGGER tms_tour_revisions_guard BEFORE UPDATE OR DELETE ON tms_tour_revisions
  FOR EACH ROW EXECUTE FUNCTION tms_tour_revisions_guard();
--> statement-breakpoint
-- Guest keys and online owners (docs/browser-booking-access.md). Every step checks first, so a
-- rerun changes nothing. Existing bookings start with no online owner.
CREATE TABLE IF NOT EXISTS "tms_guest_keys" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"channel_id" text NOT NULL,
	"hold_id" text,
	"booking_id" text,
	"key_hash" text NOT NULL,
	"sealed" text NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_reason" text,
	CONSTRAINT "tms_guest_keys_subject_check" CHECK ("tms_guest_keys"."hold_id" is not null or "tms_guest_keys"."booking_id" is not null),
	CONSTRAINT "tms_guest_keys_revoked_check" CHECK (("tms_guest_keys"."revoked_at" is null) = ("tms_guest_keys"."revoked_reason" is null))
);
--> statement-breakpoint
ALTER TABLE "tms_bookings" ADD COLUMN IF NOT EXISTS "owner_customer_id" text;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_guest_keys" ADD CONSTRAINT "tms_guest_keys_channel_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."tms_channels"("org_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_guest_keys" ADD CONSTRAINT "tms_guest_keys_hold_fk" FOREIGN KEY ("org_id","hold_id") REFERENCES "public"."tms_holds"("org_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_guest_keys" ADD CONSTRAINT "tms_guest_keys_booking_fk" FOREIGN KEY ("org_id","booking_id") REFERENCES "public"."tms_bookings"("org_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_guest_keys_org_hash_key" ON "tms_guest_keys" USING btree ("org_id","key_hash");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_guest_keys_org_hold_key" ON "tms_guest_keys" USING btree ("org_id","hold_id") WHERE "tms_guest_keys"."hold_id" is not null and "tms_guest_keys"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_guest_keys_org_booking_key" ON "tms_guest_keys" USING btree ("org_id","booking_id") WHERE "tms_guest_keys"."booking_id" is not null and "tms_guest_keys"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tms_guest_keys_org_booking_idx" ON "tms_guest_keys" USING btree ("org_id","booking_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tms_bookings_org_owner_idx" ON "tms_bookings" USING btree ("org_id","owner_customer_id") WHERE "tms_bookings"."owner_customer_id" is not null;--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_guest_keys');
--> statement-breakpoint
-- Travellers' cancellation requests (docs/site.md). Every step checks first, so a rerun changes
-- nothing.
CREATE TABLE IF NOT EXISTS "tms_cancellation_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"booking_id" text NOT NULL,
	"customer_id" text NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"estimated_refund_percent" integer NOT NULL,
	"estimated_refund" bigint NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"decision_note" text DEFAULT '' NOT NULL,
	CONSTRAINT "tms_cancellation_requests_decided_check" CHECK (("tms_cancellation_requests"."status" = 'pending') = ("tms_cancellation_requests"."decided_at" is null)),
	CONSTRAINT "tms_cancellation_requests_estimate_check" CHECK ("tms_cancellation_requests"."estimated_refund" >= 0 and "tms_cancellation_requests"."estimated_refund_percent" between 0 and 100)
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_cancellation_requests" ADD CONSTRAINT "tms_cancellation_requests_booking_fk" FOREIGN KEY ("org_id","booking_id") REFERENCES "public"."tms_bookings"("org_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_cancellation_requests_org_pending_key" ON "tms_cancellation_requests" USING btree ("org_id","booking_id") WHERE "tms_cancellation_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tms_cancellation_requests_org_booking_idx" ON "tms_cancellation_requests" USING btree ("org_id","booking_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tms_cancellation_requests_org_status_idx" ON "tms_cancellation_requests" USING btree ("org_id","status","created_at");--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_cancellation_requests');
--> statement-breakpoint
-- Each channel's website branding, draft and published, and members' preview links
-- (docs/site.md). Every step checks first, so a rerun changes nothing.
CREATE TABLE IF NOT EXISTS "tms_website_previews" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"channel_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "tms_websites" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"channel_id" text NOT NULL,
	"draft" jsonb NOT NULL,
	"published" jsonb,
	"published_at" timestamp with time zone,
	"published_by" text,
	"updated_by" text NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_website_previews" ADD CONSTRAINT "tms_website_previews_channel_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."tms_channels"("org_id","id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tms_websites" ADD CONSTRAINT "tms_websites_channel_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."tms_channels"("org_id","id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_website_previews_org_token_key" ON "tms_website_previews" USING btree ("org_id","token_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tms_website_previews_org_channel_idx" ON "tms_website_previews" USING btree ("org_id","channel_id","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tms_websites_org_channel_key" ON "tms_websites" USING btree ("org_id","channel_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_website_previews');--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_websites');
--> statement-breakpoint
-- Itinerary days in a second language. Each day keeps its words besides its tour's own, keyed by
-- language, so they travel with the day through every save and into each new version. A constant
-- default adds the column without rewriting the table, so the published-days guard never fires;
-- IF NOT EXISTS lets it run again safely, as every migration on this line does.
ALTER TABLE "tms_itinerary_days" ADD COLUMN IF NOT EXISTS "translations" jsonb DEFAULT '{}'::jsonb NOT NULL;
