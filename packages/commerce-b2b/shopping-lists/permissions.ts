import { defineAuthorization } from "@repo/auth-contract/permissions";

/** Own/other refers to the associated Customer within the selected Business Unit. */
export const shoppingListPermissions = [
  "company.shoppingLists.create",
  "company.shoppingLists.readOwn",
  "company.shoppingLists.readOthers",
  "company.shoppingLists.updateOwn",
  "company.shoppingLists.updateOthers",
  "company.shoppingLists.deleteOwn",
  "company.shoppingLists.deleteOthers",
] as const;
export const shoppingListAuthorization = defineAuthorization(
  shoppingListPermissions
);
