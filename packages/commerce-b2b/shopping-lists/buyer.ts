import { NextCommerce } from "@repo/commerce-b2b/bindings";
import { CommerceRequestContextNotFound } from "@repo/commerce-core/domain/commerce-request-context";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import type { Locale } from "@repo/i18n/types";
import { Effect } from "effect";

/** Company membership is verified by the provider; list ownership uses the site user ID. */
export const resolveShoppingListBuyer = (locale: Locale) =>
  Effect.gen(function* () {
    const context = yield* CommerceContext;
    const { principal } = context;
    if (principal._tag === "AnonymousCommercePrincipal") {
      return { buyer: undefined, store: context.store };
    }
    if (principal._tag !== "CustomerCommercePrincipal") {
      return yield* new CommerceRequestContextNotFound({
        message: "Company shopping lists require a selected Business Unit.",
        reason: "noBuyingContext",
      });
    }
    return {
      buyer: {
        authUserId: principal.authUserId,
        businessUnit: {
          id: principal.businessUnitId,
          key: principal.businessUnitKey,
        },
      },
      store: context.store,
    };
  }).pipe(NextCommerce.provideContext(locale));
