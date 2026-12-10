CREATE TABLE "tms_resource_unavailability" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resource_id" text NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" text NOT NULL,
	"updated_by" text NOT NULL,
	CONSTRAINT "tms_resource_unavailability_window_check" CHECK ("tms_resource_unavailability"."starts_at" < "tms_resource_unavailability"."ends_at"),
	CONSTRAINT "tms_resource_unavailability_status_check" CHECK ("tms_resource_unavailability"."status" in ('active', 'pending_resolution', 'advisory', 'cancelled', 'resolved')),
	CONSTRAINT "tms_resource_unavailability_kind_check" CHECK ("tms_resource_unavailability"."kind" in ('leave', 'maintenance', 'inspection', 'other'))
);
--> statement-breakpoint
ALTER TABLE "tms_resource_unavailability" ADD CONSTRAINT "tms_resource_unavailability_resource_fk" FOREIGN KEY ("org_id","resource_id") REFERENCES "public"."tms_resources"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tms_resource_unavailability_org_resource_idx" ON "tms_resource_unavailability" USING btree ("org_id","resource_id","starts_at");
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_resource_unavailability');
--> statement-breakpoint
-- The same half-open range and tenant/resource keys as the assignment exclusion.
ALTER TABLE public.tms_resource_unavailability
  ADD CONSTRAINT tms_resource_unavailability_no_overlap EXCLUDE USING gist (
    org_id WITH =, resource_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (status IN ('active', 'pending_resolution'));
--> statement-breakpoint
-- Pending resolution may overlap assignments that already exist, but blocks new assignment
-- windows. Active unavailability must start without any live assignment conflict.
-- Write the shared resource row without changing its values. This serializes both writers
-- and forces a serialization failure with an older repeatable-read snapshot.
CREATE FUNCTION public.tms_guard_resource_window() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_TABLE_NAME = 'tms_assignments' THEN
    IF NEW.freed_at IS NOT NULL THEN
      RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' THEN
      IF (OLD.org_id, OLD.resource_id, OLD.starts_at, OLD.ends_at, OLD.freed_at)
        IS NOT DISTINCT FROM (NEW.org_id, NEW.resource_id, NEW.starts_at, NEW.ends_at, NEW.freed_at) THEN
        RETURN NEW;
      END IF;
    END IF;

    UPDATE public.tms_resources SET updated_at = updated_at
      WHERE org_id = NEW.org_id AND id = NEW.resource_id;

    IF EXISTS (SELECT 1 FROM public.tms_resource_unavailability AS b
      WHERE b.org_id = NEW.org_id AND b.resource_id = NEW.resource_id
        AND b.status IN ('active', 'pending_resolution')
        AND b.starts_at < NEW.ends_at AND b.ends_at > NEW.starts_at) THEN
      RAISE EXCEPTION 'Resource has unavailability in the assignment window'
        USING ERRCODE = '23P01', CONSTRAINT = 'tms_assignments_unavailability_conflict';
    END IF;
  ELSE
    IF NEW.status NOT IN ('active', 'pending_resolution') THEN
      RETURN NEW;
    END IF;

    UPDATE public.tms_resources SET updated_at = updated_at
      WHERE org_id = NEW.org_id AND id = NEW.resource_id;

    IF NEW.status = 'active' AND EXISTS (SELECT 1 FROM public.tms_assignments AS a
      WHERE a.org_id = NEW.org_id AND a.resource_id = NEW.resource_id AND a.freed_at IS NULL
        AND a.starts_at < NEW.ends_at AND a.ends_at > NEW.starts_at) THEN
      RAISE EXCEPTION 'Resolve live assignments before activating unavailability'
        USING ERRCODE = '23P01', CONSTRAINT = 'tms_resource_unavailability_assignment_conflict';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tms_assignments_guard_unavailability
BEFORE INSERT OR UPDATE OF org_id, resource_id, starts_at, ends_at, freed_at ON public.tms_assignments
FOR EACH ROW EXECUTE FUNCTION public.tms_guard_resource_window();
--> statement-breakpoint
CREATE TRIGGER tms_unavailability_guard_assignments
BEFORE INSERT OR UPDATE OF org_id, resource_id, starts_at, ends_at, status ON public.tms_resource_unavailability
FOR EACH ROW EXECUTE FUNCTION public.tms_guard_resource_window();
