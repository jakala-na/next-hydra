import type { NextCookieStore } from "@repo/actions/next-request";
import "server-only";
import { CartId } from "@repo/commerce-core/domain/cart";
import {
  AnonymousCommerceContextRequest,
  CustomerCommerceContextRequest,
} from "@repo/commerce-core/domain/commerce-request-context";
import { getAnonymousCartIdFromCookieValue } from "@repo/commerce-core/lib/cart/utils/anonymous-cart-cookies";
import { cartCookieName } from "@repo/commerce-core/lib/current-cart/cookie";
import { decodeCommerceAuthUserId } from "@repo/commerce-core/runtime/commerce-request";
import type { CommerceRequestInput } from "@repo/commerce-core/runtime/commerce-request";
import { makeCurrentCartCookie } from "@repo/commerce-core/runtime/current-cart-cookie";
import { CommerceLocale, resolveStore } from "@repo/commerce-core/store";
import type { StoreConfiguration, StoreKey } from "@repo/commerce-core/store";
import type { Locale } from "@repo/i18n/types";
import { Effect } from "effect";

import {
  BUSINESS_UNIT_COOKIE_NAME,
  getBusinessUnitIdFromCookieValue,
} from "./business-unit-cookie";

export interface CompanyPurchasingRequestOptions {
  readonly selectedStoreKey?: StoreKey;
  readonly storeConfiguration?: StoreConfiguration;
}

/** A cookie requests a company; the company buying context verifies membership. */
export const makeCompanyPurchasingRequest = (
  locale: Locale,
  cookies: NextCookieStore,
  authUserId: string | undefined,
  options?: CompanyPurchasingRequestOptions
) =>
  decodeCommerceAuthUserId(authUserId).pipe(
    Effect.map((userId): CommerceRequestInput => {
      const store = resolveStore(
        {
          locale: CommerceLocale.make(locale),
          selectedStoreKey: options?.selectedStoreKey,
        },
        options?.storeConfiguration
      );
      const anonymousCartId = getAnonymousCartIdFromCookieValue(
        cookies.get(cartCookieName(store))?.value,
        store
      );
      return {
        context: userId
          ? new CustomerCommerceContextRequest({
              authUserId: userId,
              businessUnitId: getBusinessUnitIdFromCookieValue(
                cookies.get(BUSINESS_UNIT_COOKIE_NAME)?.value
              ),
              store,
            })
          : new AnonymousCommerceContextRequest({
              anonymousCartId:
                anonymousCartId === null
                  ? undefined
                  : CartId.make(anonymousCartId),
              store,
            }),
        currentCartCookie: makeCurrentCartCookie(cookies, store),
      };
    })
  );
