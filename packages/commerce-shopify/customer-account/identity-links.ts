import "server-only";
import { VersionedKeyValueStore } from "@repo/versioned-store";
import { Effect, Option } from "effect";

import { ShopifyCustomerSessionFailure } from "./failure";
import { claimIdentity, identityKey, IdentityLink } from "./identity-records";

export { claimIdentity, identityKey, IdentityLink } from "./identity-records";

/** Call only after independently authenticating the site user and native customer. */
export const ensureCustomerIdentity = ({
  authUserId,
  customerId,
  mayCreate,
}: {
  readonly authUserId: string;
  readonly customerId: string;
  readonly mayCreate: boolean;
}) =>
  Effect.gen(function* () {
    const records = yield* VersionedKeyValueStore;
    const byAuth = yield* records.get(
      identityKey("auth", authUserId),
      IdentityLink
    );
    const byCustomer = yield* records.get(
      identityKey("customer", customerId),
      IdentityLink
    );
    const known = [byAuth, byCustomer].flatMap(Option.toArray);
    if (
      known.some(
        ({ value }) =>
          value.authUserId !== authUserId || value.customerId !== customerId
      ) ||
      (known.length === 0 && !mayCreate)
    ) {
      return yield* new ShopifyCustomerSessionFailure({
        reason: "identityMismatch",
      });
    }
    if (known.length === 2) {
      return;
    }
    // Complete a partial first claim on retry; neither direction may ever be rebound.
    yield* claimIdentity({ authUserId, customerId });
  }).pipe(
    Effect.mapError((error) =>
      error._tag === "ShopifyCustomerSessionFailure"
        ? error
        : new ShopifyCustomerSessionFailure({
            reason:
              error._tag === "CommerceCustomerEmailConflict"
                ? "identityMismatch"
                : "unavailable",
          })
    )
  );
