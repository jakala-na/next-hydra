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
} from "@repo/db/pg-core";

const date = (name: string) =>
  timestamp(name, { mode: "date", precision: 3, withTimezone: true });
export const shoppingLists = pgTable(
  "commerce_shopping_lists",
  {
    id: text("id").primaryKey(),
    storeKey: text("store_key").notNull(),
    businessUnitId: text("business_unit_id"),
    customerId: text("customer_id"),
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
      "commerce_shopping_lists_owner_check",
      sql`${t.customerId} is not null or ${t.businessUnitId} is not null`
    ),
    index("commerce_shopping_lists_customer_idx").on(
      t.storeKey,
      t.customerId,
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
