CREATE TABLE "community_customer_post_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"handle" text NOT NULL,
	"post_id" uuid NOT NULL,
	"parent_comment_id" uuid,
	"author_customer_id" uuid NOT NULL,
	"body" text NOT NULL,
	"state" text DEFAULT 'published' NOT NULL,
	"edited_at" timestamp with time zone,
	"state_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_post_comments_id_post_uq" UNIQUE("id","post_id"),
	CONSTRAINT "community_post_comments_handle_format" CHECK ("community_customer_post_comments"."handle" ~ '^[A-Za-z0-9_-]{22}$'),
	CONSTRAINT "community_post_comments_state_valid" CHECK ("community_customer_post_comments"."state" IN ('published','withdrawn','removed')),
	CONSTRAINT "community_post_comments_body_length" CHECK (char_length(btrim("community_customer_post_comments"."body")) BETWEEN 1 AND 500),
	CONSTRAINT "community_post_comments_body_plain_text" CHECK ("community_customer_post_comments"."body" !~ '[<>]' AND "community_customer_post_comments"."body" !~ '[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]')
);
--> statement-breakpoint
ALTER TABLE "community_customer_post_comments" ADD CONSTRAINT "community_customer_post_comments_post_id_community_customer_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_customer_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_post_comments" ADD CONSTRAINT "community_customer_post_comments_author_customer_id_customers_id_fk" FOREIGN KEY ("author_customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_post_comments" ADD CONSTRAINT "community_post_comments_parent_same_post_fk" FOREIGN KEY ("parent_comment_id","post_id") REFERENCES "public"."community_customer_post_comments"("id","post_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_post_comments_handle_uq" ON "community_customer_post_comments" USING btree ("handle");--> statement-breakpoint
CREATE INDEX "community_post_comments_post_idx" ON "community_customer_post_comments" USING btree ("post_id","parent_comment_id","created_at","id");--> statement-breakpoint
CREATE INDEX "community_post_comments_author_idx" ON "community_customer_post_comments" USING btree ("author_customer_id");
--> statement-breakpoint
CREATE FUNCTION community_post_comments_one_level() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.parent_comment_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM community_customer_post_comments p WHERE p.id = NEW.parent_comment_id AND p.parent_comment_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'a reply cannot have replies' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER community_post_comments_one_level_trg BEFORE INSERT OR UPDATE OF parent_comment_id ON community_customer_post_comments
  FOR EACH ROW EXECUTE FUNCTION community_post_comments_one_level();
