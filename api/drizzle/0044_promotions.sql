CREATE TABLE "tms_promotions" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"code" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"kind" text NOT NULL,
	"percent" integer,
	"amount" bigint,
	"currency" text,
	"valid_from" date,
	"valid_until" date,
	"usage_limit" integer,
	"per_customer_limit" integer,
	"min_subtotal" bigint,
	"tour_id" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "tms_promotions_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "tms_promotions_kind_check" CHECK (("tms_promotions"."kind" = 'percent' and "tms_promotions"."percent" between 1 and 100 and "tms_promotions"."amount" is null)
    or ("tms_promotions"."kind" = 'amount' and "tms_promotions"."amount" > 0 and "tms_promotions"."percent" is null and "tms_promotions"."currency" is not null)),
	CONSTRAINT "tms_promotions_limits_check" CHECK (coalesce("tms_promotions"."usage_limit", 1) > 0 and coalesce("tms_promotions"."per_customer_limit", 1) > 0
    and ("tms_promotions"."min_subtotal" is null or ("tms_promotions"."min_subtotal" > 0 and "tms_promotions"."currency" is not null))
    and ("tms_promotions"."valid_from" is null or "tms_promotions"."valid_until" is null or "tms_promotions"."valid_from" <= "tms_promotions"."valid_until"))
);
--> statement-breakpoint
ALTER TABLE "tms_bookings" ADD COLUMN "promotion_id" text;--> statement-breakpoint
ALTER TABLE "tms_promotions" ADD CONSTRAINT "tms_promotions_tour_fk" FOREIGN KEY ("org_id","tour_id") REFERENCES "public"."tms_tours"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tms_promotions_org_code_key" ON "tms_promotions" USING btree ("org_id","code");--> statement-breakpoint
ALTER TABLE "tms_bookings" ADD CONSTRAINT "tms_bookings_promotion_fk" FOREIGN KEY ("org_id","promotion_id") REFERENCES "public"."tms_promotions"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tms_bookings_org_promotion_idx" ON "tms_bookings" USING btree ("org_id","promotion_id") WHERE "tms_bookings"."promotion_id" is not null;
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_promotions');
