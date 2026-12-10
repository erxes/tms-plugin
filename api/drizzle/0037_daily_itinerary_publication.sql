ALTER TABLE "tms_itineraries" ADD COLUMN "publication" jsonb;--> statement-breakpoint
ALTER TABLE "tms_itinerary_days" ADD COLUMN "meeting_point" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_itinerary_days" ADD COLUMN "meeting_time" text;--> statement-breakpoint
ALTER TABLE "tms_itinerary_days" ADD COLUMN "preparation" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_itinerary_days" ADD COLUMN "safety" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tms_itinerary_days" ADD COLUMN "optional_activities" text DEFAULT '' NOT NULL;