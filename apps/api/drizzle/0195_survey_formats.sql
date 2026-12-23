ALTER TABLE "survey_answers" DROP CONSTRAINT "survey_answers_question_type_check";--> statement-breakpoint
ALTER TABLE "survey_questions" DROP CONSTRAINT "survey_questions_type_check";--> statement-breakpoint
ALTER TABLE "survey_versions" ADD COLUMN "format_config" jsonb;--> statement-breakpoint
ALTER TABLE "survey_versions" ADD COLUMN "format_schema_version" integer;--> statement-breakpoint
ALTER TABLE "surveys" ADD COLUMN "format" text;--> statement-breakpoint
ALTER TABLE "survey_answers" ADD CONSTRAINT "survey_answers_question_type_check" CHECK ("survey_answers"."question_type" IN ('text','textarea','rating','single_choice','multi_choice','boolean','number','ranking'));--> statement-breakpoint
ALTER TABLE "survey_questions" ADD CONSTRAINT "survey_questions_type_check" CHECK ("survey_questions"."type" IN ('text','textarea','rating','single_choice','multi_choice','boolean','number','ranking'));--> statement-breakpoint
ALTER TABLE "surveys" ADD CONSTRAINT "surveys_format_check" CHECK ("surveys"."format" IS NULL OR "surveys"."format" IN ('multiple_choice','yes_no','rating_scale','open_ended','checklist','visual_reaction','ranking'));