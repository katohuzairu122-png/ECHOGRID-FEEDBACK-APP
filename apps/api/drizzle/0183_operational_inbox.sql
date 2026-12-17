CREATE TABLE "operational_inbox_reads" (
  "user_id" uuid NOT NULL,
  "scope_key" text NOT NULL,
  "kind" text NOT NULL,
  "source_id" uuid NOT NULL,
  "read_at" timestamp with time zone,
  CONSTRAINT "operational_inbox_reads_user_id_scope_key_kind_source_id_pk" PRIMARY KEY("user_id","scope_key","kind","source_id"),
  CONSTRAINT "operational_inbox_reads_scope_check" CHECK (("scope_key" = 'platform' AND "kind" IN ('business_registered','verification_submitted')) OR ("scope_key" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND "kind" = 'member_joined'))
);
--> statement-breakpoint
CREATE TABLE "operational_inbox_preferences" (
  "user_id" uuid NOT NULL,
  "scope_key" text NOT NULL,
  "kind" text NOT NULL,
  "enabled" boolean DEFAULT true NOT NULL,
  CONSTRAINT "operational_inbox_preferences_user_id_scope_key_kind_pk" PRIMARY KEY("user_id","scope_key","kind"),
  CONSTRAINT "operational_inbox_preferences_scope_check" CHECK (("scope_key" = 'platform' AND "kind" IN ('business_registered','verification_submitted')) OR ("scope_key" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND "kind" = 'member_joined'))
);
--> statement-breakpoint
ALTER TABLE "operational_inbox_reads" ADD CONSTRAINT "operational_inbox_reads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "operational_inbox_preferences" ADD CONSTRAINT "operational_inbox_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
