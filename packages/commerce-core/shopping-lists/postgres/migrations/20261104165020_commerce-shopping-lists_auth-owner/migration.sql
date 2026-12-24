ALTER TABLE "commerce_shopping_lists" RENAME COLUMN "customer_id" TO "auth_user_id";--> statement-breakpoint
ALTER TABLE "commerce_shopping_lists" RENAME CONSTRAINT "commerce_shopping_list_favorites_customer_check" TO "commerce_shopping_list_favorites_auth_user_check";--> statement-breakpoint
ALTER INDEX "commerce_shopping_lists_customer_idx" RENAME TO "commerce_shopping_lists_auth_user_idx";--> statement-breakpoint
ALTER TABLE "commerce_shopping_lists" DROP CONSTRAINT "commerce_shopping_lists_owner_check", ADD CONSTRAINT "commerce_shopping_lists_owner_check" CHECK ("auth_user_id" is not null or "business_unit_id" is not null);--> statement-breakpoint
ALTER TABLE "commerce_shopping_lists" DROP CONSTRAINT "commerce_shopping_list_favorites_auth_user_check", ADD CONSTRAINT "commerce_shopping_list_favorites_auth_user_check" CHECK ("purpose" <> 'favorites' or "auth_user_id" is not null);
--> statement-breakpoint
UPDATE "commerce_shopping_lists" SET "auth_user_id" = "created_by" WHERE "auth_user_id" IS NOT NULL;
