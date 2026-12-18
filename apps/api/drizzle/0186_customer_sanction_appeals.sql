CREATE TABLE "customer_sanction_appeals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"sanction_id" uuid NOT NULL,
	"statement" text NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_by" uuid,
	"review_reason" text,
	"reviewed_at" timestamp with time zone,
	"lift_id" uuid,
	CONSTRAINT "customer_sanction_appeals_status_check" CHECK ("customer_sanction_appeals"."status" IN ('submitted','upheld','overturned')),
	CONSTRAINT "customer_sanction_appeals_statement_check" CHECK (char_length(btrim("customer_sanction_appeals"."statement")) BETWEEN 10 AND 1000),
	CONSTRAINT "customer_sanction_appeals_review_shape_check" CHECK (("customer_sanction_appeals"."status" = 'submitted') = ("customer_sanction_appeals"."reviewed_at" IS NULL)),
	CONSTRAINT "customer_sanction_appeals_review_reason_check" CHECK ("customer_sanction_appeals"."review_reason" IS NULL OR char_length(btrim("customer_sanction_appeals"."review_reason")) BETWEEN 1 AND 500),
	CONSTRAINT "customer_sanction_appeals_lift_check" CHECK ("customer_sanction_appeals"."lift_id" IS NULL OR "customer_sanction_appeals"."status" = 'overturned')
);
--> statement-breakpoint
ALTER TABLE "customer_sanction_appeals" ADD CONSTRAINT "customer_sanction_appeals_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_sanction_appeals" ADD CONSTRAINT "customer_sanction_appeals_sanction_id_customer_sanctions_id_fk" FOREIGN KEY ("sanction_id") REFERENCES "public"."customer_sanctions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_sanction_appeals" ADD CONSTRAINT "customer_sanction_appeals_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_sanction_appeals" ADD CONSTRAINT "customer_sanction_appeals_lift_id_customer_sanctions_id_fk" FOREIGN KEY ("lift_id") REFERENCES "public"."customer_sanctions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_sanction_appeals_sanction_uq" ON "customer_sanction_appeals" USING btree ("sanction_id");--> statement-breakpoint
CREATE INDEX "customer_sanction_appeals_customer_idx" ON "customer_sanction_appeals" USING btree ("customer_id","submitted_at");--> statement-breakpoint
CREATE INDEX "customer_sanction_appeals_queue_idx" ON "customer_sanction_appeals" USING btree ("status","submitted_at","id");