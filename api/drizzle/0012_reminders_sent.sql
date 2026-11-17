CREATE TABLE "tms_reminders_sent" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notice" text NOT NULL,
	"record_id" text NOT NULL,
	"start_date" date NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "tms_reminders_sent_org_record_key" ON "tms_reminders_sent" USING btree ("org_id","notice","record_id","start_date");--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_reminders_sent');
