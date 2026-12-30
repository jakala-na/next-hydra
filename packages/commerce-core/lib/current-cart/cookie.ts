import { createHash } from "node:crypto";

import type { CartId } from "@repo/commerce-core/domain/cart";
import type { CurrentCartOperationFailure } from "@repo/commerce-core/domain/cart-errors";
import type { CustomerCommercePrincipal } from "@repo/commerce-core/domain/commerce-request-context";
import { storeConfiguration } from "@repo/commerce-core/store";
import type { Store } from "@repo/commerce-core/store";
import type { Effect } from "effect";

export interface CurrentCartCookie {
  readonly set: (
    id: CartId
  ) => Effect.Effect<void, CurrentCartOperationFailure>;
  readonly clear: () => Effect.Effect<void>;
}

// A personal cart can follow a guest through sign-in. Company credentials
// are specific to the verified customer and business unit.
export function cartCookieName(
  store: Pick<Store, "storeKey" | "currency" | "locale">,
  company?: Pick<CustomerCommercePrincipal, "customerId" | "businessUnitId">,
  configuration: readonly Pick<
    Store,
    "storeKey" | "currency" | "locale"
  >[] = storeConfiguration
) {
  const key = encodeURIComponent(store.storeKey)
    .replaceAll(".", "%2E")
    .replaceAll("(", "%28")
    .replaceAll(")", "%29");
  const localized = configuration.some(
    (other) =>
      other.storeKey === store.storeKey &&
      other.currency === store.currency &&
      other.locale !== store.locale
  );
  const name = `cart.${key}.${store.currency.toLowerCase()}${localized ? `.${store.locale}` : ""}`;
  if (!company) {
    return name;
  }
  const scope = createHash("sha256")
    .update(JSON.stringify([company.customerId, company.businessUnitId]))
    .digest("hex")
    .slice(0, 20);
  return `${name}.${scope}`;
}

export const cartCookiePattern =
  /^cart\.[\w!~*'%-]+\.[a-z]{3}(?:\.[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*)?(?:\.[a-f0-9]{20})?$/u;
