ALTER TABLE "bookings" ADD COLUMN "seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "seen_by" uuid;