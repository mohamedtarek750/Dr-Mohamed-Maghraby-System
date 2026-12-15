ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_email_unique";--> statement-breakpoint
ALTER TABLE "patient_profiles" ADD COLUMN "left_account_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_kind_uq" ON "users" USING btree ("email","kind");