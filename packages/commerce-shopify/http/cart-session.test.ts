import { expect, it } from "@effect/vitest";
import {
  CommerceLocale,
  resolveStore,
  Store,
  StoreKey,
} from "@repo/commerce-core/store";
import { Effect, Option } from "effect";

import { ShopifyCartPersistence } from "../cart/persistence";
import { openCartHttpSession } from "./cart-session";

const options = {
  encoded: undefined,
  now: 1000,
  scope: "shop/customer/site-session",
  secret: "secret-at-least-thirty-two-characters",
  store: resolveStore({ locale: CommerceLocale.make("en-US") }),
};
it.effect(
  "retains exact private cart credentials in authenticated ciphertext",
  () =>
    Effect.gen(function* () {
      const session = yield* openCartHttpSession(options);
      yield* ShopifyCartPersistence.pipe(
        Effect.flatMap((storage) =>
          storage.write("selected-company", {
            id: "native-cart?key=secret",
            locale: "en-US",
            shop: "example.myshopify.com",
            storeKey: "default-store",
          })
        ),
        Effect.provide(session.layer)
      );
      const encoded = session.encode();
      expect(encoded).not.toContain("native-cart");
      const restored = yield* openCartHttpSession({ ...options, encoded });
      const selected = yield* ShopifyCartPersistence.pipe(
        Effect.flatMap((storage) => storage.read("selected-company")),
        Effect.provide(restored.layer)
      );
      expect(Option.getOrThrow(selected).id).toBe("native-cart?key=secret");
    })
);

it.effect(
  "rejects expired credentials instead of treating them as a new cart",
  () =>
    Effect.gen(function* () {
      const session = yield* openCartHttpSession(options);
      const error = yield* openCartHttpSession({
        ...options,
        encoded: session.encode(),
        now: 1000 + 8 * 24 * 60 * 60 * 1000,
      }).pipe(Effect.flip);
      expect(error._tag).toBe("InvalidCartHttpSession");
    })
);

it.effect("rejects a valid envelope under another verified buyer scope", () =>
  Effect.gen(function* () {
    const session = yield* openCartHttpSession(options);
    const error = yield* openCartHttpSession({
      ...options,
      encoded: session.encode(),
      scope: "another-customer",
    }).pipe(Effect.flip);
    expect(error._tag).toBe("InvalidCartHttpSession");
  })
);

it.effect(
  "binds one cart credential to the supplied Store, locale and company",
  () =>
    Effect.gen(function* () {
      const session = yield* openCartHttpSession({
        ...options,
        companyLocationId: "company-1",
      });
      const encoded = session.encode();
      const otherCompany = yield* openCartHttpSession({
        ...options,
        companyLocationId: "company-2",
        encoded,
      }).pipe(Effect.flip);
      const otherStore = yield* openCartHttpSession({
        ...options,
        companyLocationId: "company-1",
        encoded,
        store: new Store({
          currency: options.store.currency,
          locale: options.store.locale,
          storeKey: StoreKey.make("other-store"),
        }),
      }).pipe(Effect.flip);
      const otherLocale = yield* openCartHttpSession({
        ...options,
        companyLocationId: "company-1",
        encoded,
        store: new Store({
          currency: options.store.currency,
          locale: CommerceLocale.make("fr-FR"),
          storeKey: options.store.storeKey,
        }),
      }).pipe(Effect.flip);
      expect([otherCompany._tag, otherStore._tag, otherLocale._tag]).toEqual([
        "InvalidCartHttpSession",
        "InvalidCartHttpSession",
        "InvalidCartHttpSession",
      ]);
    })
);

it.effect(
  "retains only the current cart credential without accumulating contexts",
  () =>
    Effect.gen(function* () {
      const session = yield* openCartHttpSession(options);
      yield* ShopifyCartPersistence.pipe(
        Effect.flatMap((storage) =>
          Effect.gen(function* () {
            for (let index = 0; index < 2; index += 1) {
              yield* storage.write(`cart-${index}`, {
                id: `native-cart-${index}?key=secret`,
                locale: options.store.locale,
                shop: "example.myshopify.com",
                storeKey: options.store.storeKey,
              });
            }
          })
        ),
        Effect.provide(session.layer)
      );
      const encoded = session.encode();
      expect(encoded.length).toBeLessThan(1024);
      const restored = yield* openCartHttpSession({ ...options, encoded });
      const current = yield* ShopifyCartPersistence.pipe(
        Effect.flatMap((storage) => storage.read("current-cart")),
        Effect.provide(restored.layer)
      );
      expect(Option.getOrThrow(current).id).toBe("native-cart-1?key=secret");
    })
);
