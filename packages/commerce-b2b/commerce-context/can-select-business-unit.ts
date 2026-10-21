import type { CommerceBusinessUnitId } from "@repo/commerce-core/domain/commerce-account";
import { CommerceAccounts } from "@repo/commerce-core/services/commerce-accounts";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { Effect } from "effect";

export const canSelectBusinessUnit = Effect.fn(
  "BuyingContext.canSelectBusinessUnit"
)(function* (businessUnitId: CommerceBusinessUnitId) {
  const context = yield* CommerceContext;
  if (context.principal._tag === "AnonymousCommercePrincipal") {
    return false;
  }
  const accounts = yield* CommerceAccounts;
  const memberships =
    yield* accounts.listBusinessUnitMembershipsForCustomerInStore(
      context.principal.customerId,
      context.store.storeKey
    );
  return memberships.some(
    (membership) => membership.businessUnitId === businessUnitId
  );
});
