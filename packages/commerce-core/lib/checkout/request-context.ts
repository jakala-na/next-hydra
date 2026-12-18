import { Schema } from "effect";

import {
  StorefrontAnonymousCheckoutScope,
  StorefrontCustomerCheckoutScope,
  StorefrontB2CCheckoutScope,
} from "../../domain/checkout";
import type { CheckoutScope } from "../../domain/checkout";
import {
  AnonymousCommercePrincipal,
  CustomerCommercePrincipal,
} from "../../domain/commerce-request-context";
import type { CommercePrincipal } from "../../domain/commerce-request-context";
import type { Store } from "../../store";

type CheckoutCommerceContext = {
  readonly store: Store;
  readonly principal: CommercePrincipal;
};

export const toCheckoutScope = (
  context: CheckoutCommerceContext
): CheckoutScope => {
  const { principal, store } = context;
  const { locale } = store;

  if (Schema.is(AnonymousCommercePrincipal)(principal)) {
    return new StorefrontAnonymousCheckoutScope({
      anonymousCartId: principal.anonymousCartId,
      channel: "storefrontAnonymous",
      locale,
    });
  }

  if (principal._tag === "B2CPurchasingPrincipal") {
    return new StorefrontB2CCheckoutScope({
      channel: "storefrontPersonal",
      customerId: principal.customerId,
      locale,
      storeKey: store.storeKey,
    });
  }

  if (Schema.is(CustomerCommercePrincipal)(principal)) {
    return new StorefrontCustomerCheckoutScope({
      businessUnitId: principal.businessUnitId,
      businessUnitKey: principal.businessUnitKey,
      channel: "storefrontCustomer",
      customerId: principal.customerId,
      locale,
    });
  }

  principal satisfies never;
  throw new Error("Unsupported Commerce Principal");
};
