import { describe, expect, it } from "@effect/vitest";
import { VersionedKeyValueStore } from "@repo/versioned-store";
import { Effect } from "effect";

import { claimIdentity, ensureCustomerIdentity } from "./identity-links";

const identity = { authUserId: "user-1", customerId: "customer-1" };
describe("Shopify customer identity association", () => {
  it.effect(
    "preserves an established association independently of email eligibility",
    () =>
      Effect.gen(function* () {
        yield* ensureCustomerIdentity({ ...identity, mayCreate: true });
        yield* ensureCustomerIdentity({ ...identity, mayCreate: false });
        const error = yield* ensureCustomerIdentity({
          ...identity,
          customerId: "customer-2",
          mayCreate: true,
        }).pipe(Effect.flip);
        expect(error.reason).toBe("identityMismatch");
      }).pipe(Effect.provide(VersionedKeyValueStore.layerMemory))
  );
  it.effect(
    "rejects claiming a customer already associated with another site user",
    () =>
      Effect.gen(function* () {
        yield* claimIdentity(identity);
        const error = yield* ensureCustomerIdentity({
          ...identity,
          authUserId: "user-2",
          mayCreate: true,
        }).pipe(Effect.flip);
        expect(error.reason).toBe("identityMismatch");
      }).pipe(Effect.provide(VersionedKeyValueStore.layerMemory))
  );
  it.effect("requires first-connection proof when no association exists", () =>
    Effect.gen(function* () {
      const error = yield* ensureCustomerIdentity({
        ...identity,
        mayCreate: false,
      }).pipe(Effect.flip);
      expect(error.reason).toBe("identityMismatch");
      yield* ensureCustomerIdentity({ ...identity, mayCreate: true });
      yield* ensureCustomerIdentity({ ...identity, mayCreate: false });
    }).pipe(Effect.provide(VersionedKeyValueStore.layerMemory))
  );
});
