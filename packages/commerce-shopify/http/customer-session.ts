import { createHash } from "node:crypto";

import type { VerifiedAccessToken } from "@repo/auth-contract/access-token";
import { AuthUsers } from "@repo/auth-contract/users";
import type { Store } from "@repo/commerce-core/store";
import { Effect, Layer, Redacted } from "effect";

import {
  ShopifyCustomerAccounts,
  ShopifyCustomerSessionFailure,
} from "../customer-account/accounts";
import { readCustomerProfile } from "../customer-account/client";
import { ensureCustomerIdentity } from "../customer-account/identity-links";
import { storefrontContext } from "../store";

/** Both credentials must authenticate independently; neither a customer ID nor email is accepted as authority. */
export const mobileCustomerSession = ({
  authentication,
  accessToken,
  request,
  store,
  shopId,
  fetchApi = globalThis.fetch,
}: {
  readonly authentication: VerifiedAccessToken;
  readonly accessToken: string;
  readonly request: Request;
  readonly store: Store;
  readonly shopId: string;
  readonly fetchApi?: typeof globalThis.fetch;
}) =>
  Effect.gen(function* () {
    if (!authentication.sessionId) {
      return yield* new ShopifyCustomerSessionFailure({
        reason: "unauthenticated",
      });
    }
    const users = yield* AuthUsers;
    const { user, emailVerified } = yield* users.getById(
      authentication.authUserId
    );
    if (user.id !== authentication.authUserId) {
      return yield* new ShopifyCustomerSessionFailure({
        reason: "identityMismatch",
      });
    }
    const profile = () =>
      readCustomerProfile({
        accessToken,
        fetchApi,
        i18n: storefrontContext(store),
        request,
        shopId,
      });
    const customer = yield* profile();
    yield* ensureCustomerIdentity({
      authUserId: authentication.authUserId,
      customerId: customer.id,
      mayCreate:
        emailVerified &&
        !!user.email &&
        customer.email.trim().toLowerCase() === user.email.trim().toLowerCase(),
    });
    const scope = createHash("sha256")
      .update(
        JSON.stringify([
          shopId,
          authentication.authUserId,
          authentication.sessionId,
          customer.id,
        ])
      )
      .digest("hex");
    const identity = {
      accessToken: Redacted.make(accessToken),
      authUserId: authentication.authUserId,
      cartSynchronizationPending: false,
      customer,
      scope,
    };
    return {
      identity,
      layer: Layer.succeed(ShopifyCustomerAccounts, {
        cartAccessToken: Effect.succeed(identity.accessToken),
        accountDestination: () => Effect.succeed(undefined),
        checkoutDestination: () => Effect.succeed(undefined),
        completeCartSynchronization: Effect.void,
        handle: () =>
          Effect.fail(
            new ShopifyCustomerSessionFailure({ reason: "unauthenticated" })
          ),
        profile: profile(),
        read: Effect.succeed(identity),
        refreshProfile: profile(),
      }),
    };
  });
