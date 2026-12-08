ALTER TABLE "tms_itineraries" ADD COLUMN "cover_image_id" text;--> statement-breakpoint
ALTER TABLE "tms_itinerary_days" ADD COLUMN "image_ids" text[] DEFAULT '{}'::text[] NOT NULL;