import { OrderQueryFailure } from "@repo/commerce-core/domain/order-history";
import type {
  FindOrderDetailInput,
  ListOrdersInput,
} from "@repo/commerce-core/domain/order-history";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { OrderQueries } from "@repo/commerce-core/services/order-queries";
import { Effect } from "effect";

import { hasCompanyPermission } from "../permissions";

const reader = (operation: "list" | "findById") =>
  Effect.gen(function* () {
    const { principal } = yield* CommerceContext;
    if (principal._tag !== "CustomerCommercePrincipal") {
      return yield* new OrderQueryFailure({
        message: "Select a company to view its orders.",
        operation,
        reason: "accessDenied",
      });
    }
    const allowed = yield* hasCompanyPermission("company.orders.read");
    if (!allowed) {
      return yield* new OrderQueryFailure({
        message: "Order history access has not been granted.",
        operation,
        reason: "accessDenied",
      });
    }
    return principal;
  });
export const listOrders = Effect.fn("CompanyOrders.list")(function* (
  input: ListOrdersInput
) {
  const principal = yield* reader("list");
  const queries = yield* OrderQueries;
  return yield* queries.list(principal, input);
});
export const findOrderDetail = Effect.fn("CompanyOrders.findById")(function* (
  input: FindOrderDetailInput
) {
  const principal = yield* reader("findById");
  const queries = yield* OrderQueries;
  return yield* queries.findById(principal, input);
});
