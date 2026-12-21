import type { CommerceBusinessUnitId } from "@repo/commerce-core/domain/commerce-account";
import { CommerceBuyerAccounts } from "@repo/commerce-core/services/commerce-buyer-accounts";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { Effect } from "effect";

export const canSelectBusinessUnit = Effect.fn(
  "BuyingContext.canSelectBusinessUnit"
)(function* (businessUnitId: CommerceBusinessUnitId) {
  const context = yield* CommerceContext;
  if (context.principal._tag === "AnonymousCommercePrincipal") {
    return false;
  }
  const accounts = yield* CommerceBuyerAccounts;
  const memberships =
    yield* accounts.listBusinessUnitMembershipsForCustomerInStore(
      context.principal.customerId,
      context.store
    );
  return memberships.some(
    (membership) => membership.businessUnitId === businessUnitId
  );
});
