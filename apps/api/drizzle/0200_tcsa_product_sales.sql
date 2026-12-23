CREATE TABLE "tcsa_product_sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"publication_id" uuid NOT NULL,
	"ticket_id" uuid,
	"customer_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"reverses_id" uuid,
	"units" integer NOT NULL,
	"regular_unit_minor" bigint NOT NULL,
	"promo_unit_minor" bigint NOT NULL,
	"discount_minor" bigint NOT NULL,
	"payable_minor" bigint NOT NULL,
	"currency" text NOT NULL,
	"evidence_class" text DEFAULT 'MERCHANT_ATTESTED' NOT NULL,
	"reason" text,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tcsa_product_sales_kind_valid" CHECK ("tcsa_product_sales"."kind" IN ('sale','reversal')),
	CONSTRAINT "tcsa_product_sales_shape" CHECK (("tcsa_product_sales"."kind" = 'sale' AND "tcsa_product_sales"."reverses_id" IS NULL AND "tcsa_product_sales"."ticket_id" IS NOT NULL) OR ("tcsa_product_sales"."kind" = 'reversal' AND "tcsa_product_sales"."reverses_id" IS NOT NULL AND "tcsa_product_sales"."reason" IS NOT NULL)),
	CONSTRAINT "tcsa_product_sales_units_positive" CHECK ("tcsa_product_sales"."units" > 0),
	CONSTRAINT "tcsa_product_sales_amounts" CHECK ("tcsa_product_sales"."regular_unit_minor" >= "tcsa_product_sales"."promo_unit_minor" AND "tcsa_product_sales"."promo_unit_minor" >= 0 AND "tcsa_product_sales"."discount_minor" >= 0 AND "tcsa_product_sales"."payable_minor" >= 0),
	CONSTRAINT "tcsa_product_sales_evidence_class" CHECK ("tcsa_product_sales"."evidence_class" IN ('MERCHANT_ATTESTED','POS_VERIFIED','COMMERCE_VERIFIED'))
);
--> statement-breakpoint
ALTER TABLE "tcsa_product_sales" ADD CONSTRAINT "tcsa_product_sales_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_product_sales" ADD CONSTRAINT "tcsa_product_sales_ticket_id_tcsa_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tcsa_tickets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_product_sales" ADD CONSTRAINT "tcsa_product_sales_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_product_sales" ADD CONSTRAINT "tcsa_product_sales_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_product_sales" ADD CONSTRAINT "tcsa_product_sales_publication_tenant_fk" FOREIGN KEY ("publication_id","business_id") REFERENCES "public"."tcsa_publications"("id","business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tcsa_product_sales_key_uq" ON "tcsa_product_sales" USING btree ("business_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "tcsa_product_sales_reverses_uq" ON "tcsa_product_sales" USING btree ("reverses_id");--> statement-breakpoint
CREATE INDEX "tcsa_product_sales_publication_idx" ON "tcsa_product_sales" USING btree ("publication_id","customer_id");--> statement-breakpoint
CREATE TRIGGER tcsa_product_sales_append_only BEFORE UPDATE OR DELETE ON tcsa_product_sales FOR EACH ROW EXECUTE FUNCTION tcsa_append_only();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tcsa_product_sale_tenant_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM branches b WHERE b.id = NEW.branch_id AND b.business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'TCSA_TENANT_MISMATCH: branch belongs to another business';
  END IF;
  IF NEW.ticket_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM tcsa_tickets t WHERE t.id = NEW.ticket_id AND t.business_id = NEW.business_id AND t.publication_id = NEW.publication_id AND t.customer_id = NEW.customer_id
  ) THEN
    RAISE EXCEPTION 'TCSA_TENANT_MISMATCH: ticket must belong to the same business, publication and customer';
  END IF;
  IF NEW.kind = 'reversal' AND NOT EXISTS (
    SELECT 1 FROM tcsa_product_sales s WHERE s.id = NEW.reverses_id AND s.kind = 'sale' AND s.business_id = NEW.business_id AND s.publication_id = NEW.publication_id
      AND s.customer_id = NEW.customer_id AND s.units = NEW.units AND s.discount_minor = NEW.discount_minor
  ) THEN
    RAISE EXCEPTION 'TCSA_TENANT_MISMATCH: a reversal must mirror a sale of the same business, publication and customer';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tcsa_product_sales_tenant_check_trg BEFORE INSERT ON tcsa_product_sales FOR EACH ROW EXECUTE FUNCTION tcsa_product_sale_tenant_check();
--> statement-breakpoint
CREATE TRIGGER tcsa_product_sales_no_truncate BEFORE TRUNCATE ON tcsa_product_sales FOR EACH STATEMENT EXECUTE FUNCTION tcsa_truncate_denied();
--> statement-breakpoint
ALTER TABLE tcsa_product_sales ENABLE ALWAYS TRIGGER tcsa_product_sales_no_truncate;
