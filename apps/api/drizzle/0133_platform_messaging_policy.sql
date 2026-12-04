CREATE TABLE "platform_messaging_policy" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"new_conversations_per_staff_per_hour" integer DEFAULT 30 NOT NULL,
	"new_conversations_per_business_per_hour" integer,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_messaging_policy_singleton" CHECK ("platform_messaging_policy"."id" = 1),
	CONSTRAINT "platform_messaging_policy_staff_bounds" CHECK ("platform_messaging_policy"."new_conversations_per_staff_per_hour" BETWEEN 1 AND 200),
	CONSTRAINT "platform_messaging_policy_business_bounds" CHECK ("platform_messaging_policy"."new_conversations_per_business_per_hour" IS NULL OR "platform_messaging_policy"."new_conversations_per_business_per_hour" BETWEEN 1 AND 5000)
);
