CREATE TABLE "tms_departures" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"tour_id" text NOT NULL,
	"itinerary_id" text,
	"code" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"departure_time" text,
	"return_time" text,
	"capacity" integer NOT NULL,
	"min_participants" integer DEFAULT 1 NOT NULL,
	"booking_cutoff" timestamp with time zone,
	"status" text DEFAULT 'draft' NOT NULL,
	"ready_at" timestamp with time zone,
	"ready_by" text,
	"cancel_reason" text,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "tms_departures_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "tms_itineraries" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"tour_id" text NOT NULL,
	"version" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"published_at" timestamp with time zone,
	CONSTRAINT "tms_itineraries_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "tms_itinerary_days" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"itinerary_id" text NOT NULL,
	"day_number" integer NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"start_time" text,
	"end_time" text,
	"activities" text[] DEFAULT '{}'::text[] NOT NULL,
	"meals" text[] DEFAULT '{}'::text[] NOT NULL,
	"accommodation" text DEFAULT '' NOT NULL,
	"transport" text DEFAULT '' NOT NULL,
	"supplier_id" text,
	"notes" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tms_price_rules" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"tour_id" text NOT NULL,
	"departure_id" text,
	"passenger_type" text NOT NULL,
	"amount" bigint NOT NULL,
	"single_supplement" bigint DEFAULT 0 NOT NULL,
	"min_passengers" integer DEFAULT 1 NOT NULL,
	"valid_from" date,
	"valid_until" date,
	"active" boolean DEFAULT true NOT NULL,
	"label" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tms_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"booking_prefix" text DEFAULT 'TB' NOT NULL,
	"next_booking_number" integer DEFAULT 1 NOT NULL,
	"hold_minutes" integer DEFAULT 30 NOT NULL,
	"default_currency" text,
	"default_cancellation_policy" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tms_tours" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"category" text DEFAULT '' NOT NULL,
	"destination" text DEFAULT '' NOT NULL,
	"tour_type" text DEFAULT '' NOT NULL,
	"duration_days" integer NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"difficulty" text DEFAULT '' NOT NULL,
	"min_group_size" integer DEFAULT 1 NOT NULL,
	"max_group_size" integer,
	"included" text[] DEFAULT '{}'::text[] NOT NULL,
	"excluded" text[] DEFAULT '{}'::text[] NOT NULL,
	"currency" text NOT NULL,
	"cancellation_policy" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "tms_tours_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "tms_assignments" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"departure_id" text NOT NULL,
	"resource_id" text NOT NULL,
	"role" text DEFAULT '' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tms_costs" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"departure_id" text NOT NULL,
	"category" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"supplier_id" text,
	"service_id" text,
	"resource_id" text,
	"currency" text NOT NULL,
	"exchange_rate" numeric(18, 8) DEFAULT 1 NOT NULL,
	"planned_quantity" numeric(14, 3) NOT NULL,
	"planned_unit_cost" bigint NOT NULL,
	"actual_quantity" numeric(14, 3),
	"actual_unit_cost" bigint,
	"status" text DEFAULT 'planned' NOT NULL,
	"recorded_at" timestamp with time zone,
	"approved_at" timestamp with time zone,
	"approved_by" text,
	"created_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tms_resources" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"user_id" text,
	"capacity" integer,
	"skills" text[] DEFAULT '{}'::text[] NOT NULL,
	"languages" text[] DEFAULT '{}'::text[] NOT NULL,
	"license" text DEFAULT '' NOT NULL,
	"cost_rate" bigint,
	"currency" text,
	"status" text DEFAULT 'active' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	CONSTRAINT "tms_resources_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "tms_supplier_services" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"supplier_id" text NOT NULL,
	"name" text NOT NULL,
	"category" text DEFAULT 'other' NOT NULL,
	"unit" text DEFAULT 'per_person' NOT NULL,
	"unit_cost" bigint NOT NULL,
	"currency" text NOT NULL,
	"capacity" integer,
	"active" boolean DEFAULT true NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	CONSTRAINT "tms_supplier_services_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "tms_suppliers" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"type" text DEFAULT '' NOT NULL,
	"company_id" text,
	"contact_name" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"service_area" text DEFAULT '' NOT NULL,
	"contract_reference" text DEFAULT '' NOT NULL,
	"payment_terms" text DEFAULT '' NOT NULL,
	"currency" text,
	"rating" integer,
	"status" text DEFAULT 'pending' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	CONSTRAINT "tms_suppliers_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "tms_tasks" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"departure_id" text NOT NULL,
	"title" text NOT NULL,
	"kind" text DEFAULT 'preparation' NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"assignee_user_id" text,
	"due_at" timestamp with time zone,
	"status" text DEFAULT 'pending' NOT NULL,
	"completed_at" timestamp with time zone,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tms_bookings" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" text NOT NULL,
	"tour_id" text NOT NULL,
	"departure_id" text NOT NULL,
	"itinerary_id" text,
	"customer_id" text,
	"contact_name" text DEFAULT '' NOT NULL,
	"contact_email" text DEFAULT '' NOT NULL,
	"contact_phone" text DEFAULT '' NOT NULL,
	"channel" text DEFAULT 'direct' NOT NULL,
	"agent_name" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"hold_id" text,
	"currency" text NOT NULL,
	"price" jsonb NOT NULL,
	"total_amount" bigint NOT NULL,
	"deposit_amount" bigint DEFAULT 0 NOT NULL,
	"paid_amount" bigint DEFAULT 0 NOT NULL,
	"refunded_amount" bigint DEFAULT 0 NOT NULL,
	"cancellation_policy" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"external_reference" text,
	"idempotency_key" text,
	"notes" text DEFAULT '' NOT NULL,
	"confirmed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"created_by" text NOT NULL,
	CONSTRAINT "tms_bookings_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "tms_holds" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"departure_id" text NOT NULL,
	"seats" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"idempotency_key" text,
	"created_by" text NOT NULL,
	CONSTRAINT "tms_holds_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "tms_passengers" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"booking_id" text NOT NULL,
	"departure_id" text NOT NULL,
	"customer_id" text,
	"first_name" text NOT NULL,
	"last_name" text DEFAULT '' NOT NULL,
	"passenger_type" text DEFAULT 'adult' NOT NULL,
	"single_room" boolean DEFAULT false NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"birth_date" date,
	"nationality" text DEFAULT '' NOT NULL,
	"document_type" text DEFAULT '' NOT NULL,
	"document_number" text DEFAULT '' NOT NULL,
	"document_expiry" date,
	"emergency_contact" text DEFAULT '' NOT NULL,
	"special_requirements" text DEFAULT '' NOT NULL,
	"dietary_requirements" text DEFAULT '' NOT NULL,
	"attendance" text DEFAULT 'expected' NOT NULL,
	"checked_in_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "tms_payments" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"booking_id" text NOT NULL,
	"invoice_id" text NOT NULL,
	"amount" bigint NOT NULL,
	"paid_amount" bigint DEFAULT 0 NOT NULL,
	"refunded_amount" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_by" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tms_departures" ADD CONSTRAINT "tms_departures_tour_fk" FOREIGN KEY ("org_id","tour_id") REFERENCES "public"."tms_tours"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_departures" ADD CONSTRAINT "tms_departures_itinerary_fk" FOREIGN KEY ("org_id","itinerary_id") REFERENCES "public"."tms_itineraries"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_itineraries" ADD CONSTRAINT "tms_itineraries_tour_fk" FOREIGN KEY ("org_id","tour_id") REFERENCES "public"."tms_tours"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_itinerary_days" ADD CONSTRAINT "tms_itinerary_days_itinerary_fk" FOREIGN KEY ("org_id","itinerary_id") REFERENCES "public"."tms_itineraries"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_price_rules" ADD CONSTRAINT "tms_price_rules_tour_fk" FOREIGN KEY ("org_id","tour_id") REFERENCES "public"."tms_tours"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_price_rules" ADD CONSTRAINT "tms_price_rules_departure_fk" FOREIGN KEY ("org_id","departure_id") REFERENCES "public"."tms_departures"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_assignments" ADD CONSTRAINT "tms_assignments_departure_fk" FOREIGN KEY ("org_id","departure_id") REFERENCES "public"."tms_departures"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_assignments" ADD CONSTRAINT "tms_assignments_resource_fk" FOREIGN KEY ("org_id","resource_id") REFERENCES "public"."tms_resources"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_costs" ADD CONSTRAINT "tms_costs_departure_fk" FOREIGN KEY ("org_id","departure_id") REFERENCES "public"."tms_departures"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_costs" ADD CONSTRAINT "tms_costs_supplier_fk" FOREIGN KEY ("org_id","supplier_id") REFERENCES "public"."tms_suppliers"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_costs" ADD CONSTRAINT "tms_costs_service_fk" FOREIGN KEY ("org_id","service_id") REFERENCES "public"."tms_supplier_services"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_costs" ADD CONSTRAINT "tms_costs_resource_fk" FOREIGN KEY ("org_id","resource_id") REFERENCES "public"."tms_resources"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_supplier_services" ADD CONSTRAINT "tms_supplier_services_supplier_fk" FOREIGN KEY ("org_id","supplier_id") REFERENCES "public"."tms_suppliers"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_tasks" ADD CONSTRAINT "tms_tasks_departure_fk" FOREIGN KEY ("org_id","departure_id") REFERENCES "public"."tms_departures"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_bookings" ADD CONSTRAINT "tms_bookings_tour_fk" FOREIGN KEY ("org_id","tour_id") REFERENCES "public"."tms_tours"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_bookings" ADD CONSTRAINT "tms_bookings_departure_fk" FOREIGN KEY ("org_id","departure_id") REFERENCES "public"."tms_departures"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_bookings" ADD CONSTRAINT "tms_bookings_hold_fk" FOREIGN KEY ("org_id","hold_id") REFERENCES "public"."tms_holds"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_holds" ADD CONSTRAINT "tms_holds_departure_fk" FOREIGN KEY ("org_id","departure_id") REFERENCES "public"."tms_departures"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_passengers" ADD CONSTRAINT "tms_passengers_booking_fk" FOREIGN KEY ("org_id","booking_id") REFERENCES "public"."tms_bookings"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tms_payments" ADD CONSTRAINT "tms_payments_booking_fk" FOREIGN KEY ("org_id","booking_id") REFERENCES "public"."tms_bookings"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tms_departures_org_code_key" ON "tms_departures" USING btree ("org_id",lower("code"));--> statement-breakpoint
CREATE INDEX "tms_departures_org_start_idx" ON "tms_departures" USING btree ("org_id","start_date","id");--> statement-breakpoint
CREATE INDEX "tms_departures_org_tour_idx" ON "tms_departures" USING btree ("org_id","tour_id","start_date");--> statement-breakpoint
CREATE UNIQUE INDEX "tms_itineraries_org_tour_version_key" ON "tms_itineraries" USING btree ("org_id","tour_id","version");--> statement-breakpoint
CREATE INDEX "tms_itinerary_days_org_itinerary_idx" ON "tms_itinerary_days" USING btree ("org_id","itinerary_id","day_number","position");--> statement-breakpoint
CREATE INDEX "tms_price_rules_org_tour_idx" ON "tms_price_rules" USING btree ("org_id","tour_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tms_settings_org_key" ON "tms_settings" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tms_tours_org_code_key" ON "tms_tours" USING btree ("org_id",lower("code"));--> statement-breakpoint
CREATE INDEX "tms_tours_org_created_idx" ON "tms_tours" USING btree ("org_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tms_assignments_org_departure_idx" ON "tms_assignments" USING btree ("org_id","departure_id");--> statement-breakpoint
CREATE INDEX "tms_assignments_org_resource_idx" ON "tms_assignments" USING btree ("org_id","resource_id","starts_at");--> statement-breakpoint
CREATE INDEX "tms_costs_org_departure_idx" ON "tms_costs" USING btree ("org_id","departure_id");--> statement-breakpoint
CREATE INDEX "tms_resources_org_type_idx" ON "tms_resources" USING btree ("org_id","type","name");--> statement-breakpoint
CREATE INDEX "tms_supplier_services_org_supplier_idx" ON "tms_supplier_services" USING btree ("org_id","supplier_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tms_suppliers_org_name_key" ON "tms_suppliers" USING btree ("org_id",lower("name"));--> statement-breakpoint
CREATE INDEX "tms_tasks_org_departure_idx" ON "tms_tasks" USING btree ("org_id","departure_id","status");--> statement-breakpoint
CREATE INDEX "tms_tasks_org_assignee_idx" ON "tms_tasks" USING btree ("org_id","assignee_user_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "tms_bookings_org_number_key" ON "tms_bookings" USING btree ("org_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "tms_bookings_org_idempotency_key" ON "tms_bookings" USING btree ("org_id","idempotency_key") WHERE "tms_bookings"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "tms_bookings_org_created_idx" ON "tms_bookings" USING btree ("org_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tms_bookings_org_departure_idx" ON "tms_bookings" USING btree ("org_id","departure_id","status");--> statement-breakpoint
CREATE INDEX "tms_bookings_org_customer_idx" ON "tms_bookings" USING btree ("org_id","customer_id");--> statement-breakpoint
CREATE INDEX "tms_holds_org_departure_idx" ON "tms_holds" USING btree ("org_id","departure_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "tms_holds_org_idempotency_key" ON "tms_holds" USING btree ("org_id","idempotency_key") WHERE "tms_holds"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "tms_passengers_org_booking_idx" ON "tms_passengers" USING btree ("org_id","booking_id");--> statement-breakpoint
CREATE INDEX "tms_passengers_org_departure_idx" ON "tms_passengers" USING btree ("org_id","departure_id","last_name");--> statement-breakpoint
CREATE UNIQUE INDEX "tms_payments_org_invoice_key" ON "tms_payments" USING btree ("org_id","invoice_id");--> statement-breakpoint
CREATE INDEX "tms_payments_org_booking_idx" ON "tms_payments" USING btree ("org_id","booking_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_departures');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_itineraries');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_itinerary_days');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_price_rules');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_settings');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_tours');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_assignments');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_costs');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_resources');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_supplier_services');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_suppliers');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_tasks');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_bookings');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_holds');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_passengers');
--> statement-breakpoint
SELECT core_enable_tenant_rls('tms_payments');
