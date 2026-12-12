CREATE TABLE "loyalty_redemption_schedules" (
	"program_id" uuid PRIMARY KEY NOT NULL,
	"business_id" uuid NOT NULL,
	"configuration" jsonb NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "loyalty_redemption_schedules" ADD CONSTRAINT "loyalty_redemption_schedule_program_business_fk" FOREIGN KEY ("program_id","business_id") REFERENCES "public"."loyalty_programs"("id","business_id") ON DELETE restrict ON UPDATE no action;