import { describe, expect, it } from "@effect/vitest";
import {
  accessTokenPermissionAdapterLayer,
  PermissionAdapter,
} from "@repo/auth-contract/permissions";
import {
  CommerceBusinessUnitId,
  CommerceBusinessUnitKey,
  CommerceCustomerId,
} from "@repo/commerce-core/domain/commerce-account";
import {
  AuthUserId,
  CustomerCommercePrincipal,
} from "@repo/commerce-core/domain/commerce-request-context";
import { CurrencyCode } from "@repo/commerce-core/domain/money";
import { ListOrdersInput } from "@repo/commerce-core/domain/order-history";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { OrderQueries } from "@repo/commerce-core/services/order-queries";
import { CommerceLocale, Store, StoreKey } from "@repo/commerce-core/store";
import { Effect, Layer, Option, Schema } from "effect";

import { listOrders } from "./programs";

const principal = new CustomerCommercePrincipal({
  authUserId: AuthUserId.make("user"),
  businessUnitId: CommerceBusinessUnitId.make("company"),
  businessUnitKey: CommerceBusinessUnitKey.make("company-key"),
  customerId: CommerceCustomerId.make("customer"),
  roles: ["buyer"],
});
const input = Schema.decodeUnknownSync(ListOrdersInput)({
  limit: 20,
  locale: "en-US",
  stores: { _tag: "AllStores" },
});
const fixture = (
  allowed: boolean,
  permissionLayer?: Layer.Layer<PermissionAdapter>
) => {
  let reads = 0;
  const checks: string[] = [];
  const layer = Layer.mergeAll(
    Layer.succeed(CommerceContext, {
      customerPrincipal: () => Effect.succeed(principal),
      customerProfile: () => Effect.die("unused"),
      principal,
      store: new Store({
        currency: CurrencyCode.make("USD"),
        locale: CommerceLocale.make("en-US"),
        storeKey: StoreKey.make("test-store"),
      }),
    }),
    permissionLayer ??
      Layer.succeed(PermissionAdapter, {
        has: (context, permission) =>
          Effect.sync(() => {
            expect(context.scope).toEqual({
              id: "company",
              type: "business-unit",
            });
            checks.push(permission);
            return allowed;
          }),
      }),
    Layer.succeed(OrderQueries, {
      findById: () => Effect.succeed(Option.none()),
      list: (actor, query) =>
        Effect.sync(() => {
          reads += 1;
          expect(actor).toEqual(principal);
          expect(query).toEqual(input);
          return { items: [] };
        }),
    })
  );
  return { checks, layer, reads: () => reads };
};
describe("company order history authorization", () => {
  it.effect("allows an ordinary buyer with the company read permission", () =>
    Effect.gen(function* () {
      const source = fixture(true);
      yield* listOrders(input).pipe(Effect.provide(source.layer));
      expect(source.checks).toEqual(["company.orders.read"]);
      expect(source.reads()).toBe(1);
    })
  );
  it.effect(
    "denies before provider access when the selected-company grant is absent",
    () =>
      Effect.gen(function* () {
        const source = fixture(false);
        const failure = yield* listOrders(input).pipe(
          Effect.provide(source.layer),
          Effect.flip
        );
        expect(failure).toMatchObject({
          _tag: "OrderQueryFailure",
          reason: "accessDenied",
        });
        expect(source.reads()).toBe(0);
      })
  );
});

const grantFor = (id: string) =>
  accessTokenPermissionAdapterLayer({
    authUserId: AuthUserId.make("user"),
    permissionGrants: {
      grants: [
        {
          permissions: ["company.orders.read"],
          scope: { id, type: "business-unit" },
        },
      ],
      version: 1,
    },
  });

describe("bearer company order authority", () => {
  it.effect(
    "uses the verified shopper's grant for the selected company only",
    () =>
      Effect.gen(function* () {
        const matching = fixture(false, grantFor("company"));
        yield* listOrders(input).pipe(Effect.provide(matching.layer));
        expect(matching.reads()).toBe(1);
        const other = fixture(false, grantFor("other-company"));
        const failure = yield* listOrders(input).pipe(
          Effect.provide(other.layer),
          Effect.flip
        );
        expect(failure).toMatchObject({ reason: "accessDenied" });
        expect(other.reads()).toBe(0);
      })
  );
});
