ALTER TABLE "tms_tasks" ADD COLUMN "supplier_commitment_id" text;--> statement-breakpoint
ALTER TABLE "tms_tasks" ADD COLUMN "follow_up_kind" text;--> statement-breakpoint
ALTER TABLE "tms_tasks" ADD COLUMN "follow_up_basis" text;--> statement-breakpoint
ALTER TABLE "tms_tasks" ADD COLUMN "follow_up_day" date;--> statement-breakpoint
ALTER TABLE "tms_tasks" ADD COLUMN "follow_up_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_tasks" ADD CONSTRAINT "tms_tasks_supplier_commitment_fk" FOREIGN KEY ("org_id","supplier_commitment_id") REFERENCES "public"."tms_supplier_commitments"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_tasks" ADD CONSTRAINT "tms_tasks_org_supplier_follow_up_key" UNIQUE("org_id","supplier_commitment_id","follow_up_kind");--> statement-breakpoint
ALTER TABLE "tms_tasks" ADD CONSTRAINT "tms_tasks_supplier_follow_up_check" CHECK (
      ("tms_tasks"."supplier_commitment_id" is null and "tms_tasks"."follow_up_kind" is null
        and "tms_tasks"."follow_up_basis" is null and "tms_tasks"."follow_up_day" is null and "tms_tasks"."follow_up_version" = 0)
      or ("tms_tasks"."supplier_commitment_id" is not null
        and coalesce("tms_tasks"."follow_up_kind" in ('confirmation', 'cancellation_deadline'), false)
        and "tms_tasks"."follow_up_day" is not null and "tms_tasks"."follow_up_version" > 0 and not "tms_tasks"."required"
        and ("tms_tasks"."follow_up_basis" is not null or "tms_tasks"."status" = 'completed'))
    );