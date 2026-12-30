/* oxlint-disable promise/prefer-await-to-callbacks, promise/prefer-await-to-then -- Effect combinators use callback APIs to transform Effect values. */
import "server-only";
import type { NextCookieStore } from "@repo/actions/next-request";
import {
  BUSINESS_UNIT_COOKIE_NAME,
  getBusinessUnitIdFromCookieValue,
} from "@repo/commerce-b2b/commerce-context/business-unit-cookie";
import { PURCHASING_CONTEXT_COOKIE_NAME } from "@repo/commerce-core/commerce-context/purchasing-context-cookie";
import { CartId } from "@repo/commerce-core/domain/cart";
import {
  AnonymousCommerceContextRequest,
  CustomerCommerceContextRequest,
  B2CPurchasingContextRequest,
} from "@repo/commerce-core/domain/commerce-request-context";
import { getAnonymousCartIdFromCookieValue } from "@repo/commerce-core/lib/cart/utils/anonymous-cart-cookies";
import { cartCookieName } from "@repo/commerce-core/lib/current-cart/cookie";
import { decodeCommerceAuthUserId } from "@repo/commerce-core/runtime/commerce-request";
import type { CommerceRequestInput } from "@repo/commerce-core/runtime/commerce-request";
import { makeCurrentCartCookie } from "@repo/commerce-core/runtime/current-cart-cookie";
import { CommerceLocale, resolveStore } from "@repo/commerce-core/store";
import type { StoreKey } from "@repo/commerce-core/store";
import type { Locale } from "@repo/i18n/types";
import { Effect } from "effect";

export interface NextCommerceRequestOptions {
  readonly selectedStoreKey?: StoreKey;
}

export const makeCommerceRequest = (
  locale: Locale,
  cookieStore: NextCookieStore,
  authUserId: string | undefined,
  options?: NextCommerceRequestOptions
) => {
  const commerceLocale = CommerceLocale.make(locale);
  const store =
    options?.selectedStoreKey === undefined
      ? resolveStore({ locale: commerceLocale })
      : resolveStore({
          locale: commerceLocale,
          selectedStoreKey: options.selectedStoreKey,
        });
  const businessUnitId = getBusinessUnitIdFromCookieValue(
    cookieStore.get(BUSINESS_UNIT_COOKIE_NAME)?.value
  );
  const anonymousCartId = getAnonymousCartIdFromCookieValue(
    cookieStore.get(cartCookieName(store))?.value,
    store
  );
  const currentCartCookie = makeCurrentCartCookie(cookieStore, store);

  return decodeCommerceAuthUserId(authUserId).pipe(
    Effect.map((decodedAuthUserId): CommerceRequestInput => {
      if (decodedAuthUserId === undefined) {
        const anonymousContext: ConstructorParameters<
          typeof AnonymousCommerceContextRequest
        >[0] = { store };
        if (anonymousCartId !== null) {
          Object.assign(anonymousContext, {
            anonymousCartId: CartId.make(anonymousCartId),
          });
        }

        return {
          context: new AnonymousCommerceContextRequest(anonymousContext),
          currentCartCookie,
        };
      }

      if (
        cookieStore.get(PURCHASING_CONTEXT_COOKIE_NAME)?.value === "personal"
      ) {
        return {
          context: new B2CPurchasingContextRequest({
            authUserId: decodedAuthUserId,
            store,
          }),
          currentCartCookie,
        };
      }

      const customerContext: ConstructorParameters<
        typeof CustomerCommerceContextRequest
      >[0] = {
        authUserId: decodedAuthUserId,
        store,
      };
      if (businessUnitId !== undefined) {
        Object.assign(customerContext, { businessUnitId });
      }

      return {
        context: new CustomerCommerceContextRequest(customerContext),
        currentCartCookie,
      };
    })
  );
};
