CREATE UNIQUE INDEX "b2b_partnerships_id_business_a_uq" ON "b2b_partnerships" USING btree ("id","business_a_id");--> statement-breakpoint
ALTER TABLE "b2b_moderation_actions" DROP CONSTRAINT "b2b_moderation_actions_partnership_id_b2b_partnerships_id_fk";--> statement-breakpoint
ALTER TABLE "b2b_moderation_actions" ADD CONSTRAINT "b2b_moderation_actions_partnership_business_fk" FOREIGN KEY ("partnership_id","target_business_id") REFERENCES "public"."b2b_partnerships"("id","business_a_id") ON DELETE restrict ON UPDATE no action;
