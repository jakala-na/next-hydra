import { sql } from "@repo/db/orm";
import {
  bigint,
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  uniqueIndex,
} from "@repo/db/pg-core";

import type { ShoppingListPurpose } from "../../domain/shopping-list";

const date = (name: string) =>
  timestamp(name, { mode: "date", precision: 3, withTimezone: true });
export const shoppingLists = pgTable(
  "commerce_shopping_lists",
  {
    id: text("id").primaryKey(),
    storeKey: text("store_key").notNull(),
    purpose: text("purpose")
      .$type<ShoppingListPurpose>()
      .notNull()
      .default("shopping"),
    businessUnitId: text("business_unit_id"),
    authUserId: text("auth_user_id"),
    name: jsonb("name").$type<Readonly<Record<string, string>>>().notNull(),
    description: jsonb("description").$type<Readonly<Record<string, string>>>(),
    revision: uuid("revision").notNull(),
    createdAt: date("created_at").notNull(),
    updatedAt: date("updated_at").notNull(),
    createdBy: text("created_by"),
    updatedBy: text("updated_by"),
  },
  (t) => [
    check(
      "commerce_shopping_list_purpose_check",
      sql`${t.purpose} in ('shopping', 'favorites')`
    ),
    check(
      "commerce_shopping_list_favorites_auth_user_check",
      sql`${t.purpose} <> 'favorites' or ${t.authUserId} is not null`
    ),
    uniqueIndex("commerce_shopping_list_favorites_owner_idx")
      .on(t.storeKey, t.authUserId, sql`coalesce(${t.businessUnitId}, '')`)
      .where(sql`${t.purpose} = 'favorites'`),
    check(
      "commerce_shopping_lists_owner_check",
      sql`${t.authUserId} is not null or ${t.businessUnitId} is not null`
    ),
    index("commerce_shopping_lists_auth_user_idx").on(
      t.storeKey,
      t.authUserId,
      t.createdAt,
      t.id
    ),
    index("commerce_shopping_lists_company_idx").on(
      t.storeKey,
      t.businessUnitId,
      t.createdAt,
      t.id
    ),
  ]
);
export const shoppingListItems = pgTable(
  "commerce_shopping_list_items",
  {
    id: text("id").primaryKey(),
    listId: text("list_id")
      .notNull()
      .references(() => shoppingLists.id, { onDelete: "cascade" }),
    variantId: text("variant_id").notNull(),
    quantity: bigint("quantity", { mode: "number" }).notNull(),
    addedAt: date("added_at").notNull(),
  },
  (t) => [
    check("commerce_shopping_list_quantity_check", sql`${t.quantity} > 0`),
    index("commerce_shopping_list_items_list_idx").on(t.listId),
  ]
);
