CREATE TABLE "commerce_shopping_list_items" (
	"id" text PRIMARY KEY,
	"list_id" text NOT NULL,
	"variant_id" text NOT NULL,
	"quantity" bigint NOT NULL,
	"added_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "commerce_shopping_list_quantity_check" CHECK ("quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "commerce_shopping_lists" (
	"id" text PRIMARY KEY,
	"store_key" text NOT NULL,
	"business_unit_id" text,
	"customer_id" text,
	"name" jsonb NOT NULL,
	"description" jsonb,
	"revision" uuid NOT NULL,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	"created_by" text,
	"updated_by" text,
	CONSTRAINT "commerce_shopping_lists_owner_check" CHECK ("customer_id" is not null or "business_unit_id" is not null)
);
--> statement-breakpoint
CREATE INDEX "commerce_shopping_list_items_list_idx" ON "commerce_shopping_list_items" ("list_id");--> statement-breakpoint
CREATE INDEX "commerce_shopping_lists_customer_idx" ON "commerce_shopping_lists" ("store_key","customer_id","created_at","id");--> statement-breakpoint
CREATE INDEX "commerce_shopping_lists_company_idx" ON "commerce_shopping_lists" ("store_key","business_unit_id","created_at","id");--> statement-breakpoint
ALTER TABLE "commerce_shopping_list_items" ADD CONSTRAINT "commerce_shopping_list_items_ddBanQ7HYeGm_fkey" FOREIGN KEY ("list_id") REFERENCES "commerce_shopping_lists"("id") ON DELETE CASCADE;