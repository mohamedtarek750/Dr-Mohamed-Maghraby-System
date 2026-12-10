CREATE TABLE "schedule_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"before" jsonb NOT NULL,
	"after" jsonb,
	"informed_at" timestamp with time zone,
	"informed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "free_change_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "receipt_due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "receipt_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "transfer_ref" text;--> statement-breakpoint
ALTER TABLE "schedule_exceptions" ADD COLUMN "template_id" uuid;--> statement-breakpoint
ALTER TABLE "schedule_templates" ADD COLUMN "valid_from" date;--> statement-breakpoint
ALTER TABLE "schedule_templates" ADD COLUMN "valid_to" date;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "transfer_reset_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "schedule_notices" ADD CONSTRAINT "schedule_notices_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "schedule_notices_booking_idx" ON "schedule_notices" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "schedule_notices_open_idx" ON "schedule_notices" USING btree ("informed_at");