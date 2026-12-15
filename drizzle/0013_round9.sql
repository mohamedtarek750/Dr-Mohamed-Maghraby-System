ALTER TABLE "bookings" ADD COLUMN "seat_category" text;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "pending_seat_category" text;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "progress_rating" integer;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "progress_note" text;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "progress_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "patient_questions" text;--> statement-breakpoint
ALTER TABLE "patient_profiles" ADD COLUMN "birth_date" date;--> statement-breakpoint
ALTER TABLE "patient_profiles" ADD COLUMN "medications" text;