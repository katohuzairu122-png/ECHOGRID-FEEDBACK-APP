CREATE TABLE "guided_task_reminder_states" (
	"user_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"workflow" text NOT NULL,
	"snoozed_until" timestamp with time zone,
	"dismissed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guided_task_reminder_states_user_id_business_id_workflow_pk" PRIMARY KEY("user_id","business_id","workflow"),
	CONSTRAINT "guided_task_reminder_states_workflow_check" CHECK ("guided_task_reminder_states"."workflow" in ('survey','loyalty_programme','communication_campaign'))
);
--> statement-breakpoint
ALTER TABLE "guided_task_reminder_states" ADD CONSTRAINT "guided_task_reminder_states_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guided_task_reminder_states" ADD CONSTRAINT "guided_task_reminder_states_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guided_task_reminder_states_business_idx" ON "guided_task_reminder_states" USING btree ("business_id");