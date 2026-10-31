import { createApiBuilderFromCtpClient } from "@commercetools/platform-sdk";
import { ClientBuilder } from "@commercetools/ts-client";
import { describe, expect, it } from "@effect/vitest";
import {
  CommerceAccount,
  CommerceBusinessUnitId,
  CommerceCustomerId,
} from "@repo/commerce-core/domain/commerce-account";
import { CompanyPurchasingPolicyKey } from "@repo/commerce-core/domain/company-purchasing-policy";
import { CompanyPurchasingPolicies } from "@repo/commerce-core/services/company-purchasing-policies";
import { CommerceLocale, StoreKey } from "@repo/commerce-core/store";
import { Effect, Schema } from "effect";

import { companyPurchasingPoliciesLayerFrom } from "./purchasing-policies";

const policy = {
  currency: "USD",
  distributionChannelId: "distribution-1",
  key: CompanyPurchasingPolicyKey.make("gold-earthworks"),
  label: "Gold dealers / Earthworks",
  locale: CommerceLocale.make("en-US"),
  pricingGroupKey: "gold-dealers",
  storeKey: StoreKey.make("default-store"),
  supplyChannelId: "supply-1",
};
const account = new CommerceAccount({
  businessUnitId: CommerceBusinessUnitId.make("company-1"),
  customerId: CommerceCustomerId.make("customer-1"),
  registrationId: "registration-1",
});
const fixture = (bindings = [policy]) => {
  let unit = {
    id: "company-1",
    storeMode: "Explicit",
    stores: [{ key: "other-store", typeId: "store" }],
    version: 1,
  };
  let wrongChannel = false;
  let lose = false;
  let writes = 0;
  let reads = 0;
  const units = new Map([
    ["company-1", unit],
    ["company-2", { ...unit, id: "company-2" }],
  ]);
  const stored = new Map<string, object>();
  const fetchApi: typeof fetch = async (url, init) => {
    const href = new Request(url).url;
    if (href.includes("/channels/")) {
      const id = href.split("/").at(-1);
      return Response.json({
        id: wrongChannel ? "wrong-channel" : id,
        key: `prices-${id}`,
        roles: ["ProductDistribution"],
      });
    }
    const unitId = href.includes("/business-units/")
      ? href.split("/").at(-1)
      : undefined;
    if (unitId) {
      unit = units.get(unitId) ?? unit;
    }
    if (href.includes("/custom-objects")) {
      if (init?.method === "POST") {
        const body = Schema.decodeSync(
          Schema.fromJsonString(
            Schema.Struct({
              key: Schema.String,
              value: Schema.Record(Schema.String, Schema.Json),
            })
          )
        )(Schema.decodeUnknownSync(Schema.String)(init.body));
        const record = { value: body.value, version: 1 };
        stored.set(body.key, record);
        return Response.json(record);
      }
      const key = new URL(href).pathname.split("/").at(-1) ?? "";
      const current = stored.get(key);
      return current
        ? Response.json(current)
        : Response.json({ message: "Not found" }, { status: 404 });
    }
    if (init?.method === "POST") {
      const bodyText = Schema.decodeUnknownSync(Schema.String)(init.body);
      const { actions, version } = Schema.decodeSync(
        Schema.fromJsonString(
          Schema.Struct({
            actions: Schema.NonEmptyArray(
              Schema.Struct({
                action: Schema.Literal("setStoreMode"),
                storeMode: Schema.Literal("Explicit"),
                stores: Schema.Array(
                  Schema.Struct({
                    key: Schema.String,
                    typeId: Schema.Literal("store"),
                  })
                ),
              })
            ),
            version: Schema.Finite,
          })
        )
      )(bodyText);
      expect(version).toBe(unit.version);
      writes += 1;
      unit = {
        ...unit,
        storeMode: actions[0].storeMode,
        stores: [...actions[0].stores],
        version: unit.version + 1,
      };
      if (unitId) {
        units.set(unitId, unit);
      }
      if (lose) {
        lose = false;
        throw new Error("Lost after commit");
      }
      return await Promise.resolve(Response.json(unit));
    }
    reads += 1;
    if (href.includes("/stores/")) {
      return await Promise.resolve(
        Response.json({
          distributionChannels: bindings.map((binding) => ({
            id: binding.distributionChannelId,
          })),
          key: policy.storeKey,
          supplyChannels: [{ id: policy.supplyChannelId }],
        })
      );
    }
    return await Promise.resolve(Response.json(unit));
  };
  const client = new ClientBuilder()
    .withProjectKey("test")
    .withHttpMiddleware({
      enableRetry: false,
      host: "https://ct.example",
      httpClient: fetchApi,
    })
    .build();
  const api = createApiBuilderFromCtpClient(client).withProjectKey({
    projectKey: "test",
  });
  return {
    invalidate: () => {
      wrongChannel = true;
    },
    layer: companyPurchasingPoliciesLayerFrom(api, bindings),
    lose: () => {
      lose = true;
    },
    reads: () => reads,
    stored,
    unit: () => units.get("company-1"),
    writes: () => writes,
  };
};

describe("Commercetools approval purchasing assignment", () => {
  it.effect(
    "attaches the preprovisioned native Store, preserves other Stores and reconciles a lost response",
    () =>
      Effect.gen(function* () {
        const source = fixture();
        yield* Effect.gen(function* () {
          const policies = yield* CompanyPurchasingPolicies;
          expect((yield* policies.list(policy.storeKey))[0]).not.toHaveProperty(
            "distributionChannelId"
          );
          source.lose();
          yield* policies.assign({ account, policy }).pipe(Effect.flip);
          yield* policies.assign({ account, policy });
          expect(source.unit()?.stores.map(({ key }) => key)).toEqual([
            "other-store",
            policy.storeKey,
          ]);
          expect(source.writes()).toBe(1);
        }).pipe(Effect.provide(source.layer));
      })
  );
  it.effect(
    "rejects changed buying terms and a mismatched native pricing channel before assignment",
    () =>
      Effect.gen(function* () {
        const source = fixture();
        yield* Effect.gen(function* () {
          const policies = yield* CompanyPurchasingPolicies;
          yield* policies
            .assign({
              account,
              policy: { ...policy, pricingGroupKey: "another-group" },
            })
            .pipe(Effect.flip);
          expect(source.reads()).toBe(0);
          source.invalidate();
          yield* policies.assign({ account, policy }).pipe(Effect.flip);
          expect(source.writes()).toBe(0);
        }).pipe(Effect.provide(source.layer));
      })
  );
});

it.effect(
  "approves different company pricing groups in the same public Store catalog",
  () =>
    Effect.gen(function* () {
      const silver = {
        ...policy,
        distributionChannelId: "distribution-2",
        key: CompanyPurchasingPolicyKey.make("silver-earthworks"),
        label: "Silver dealers / Earthworks",
        pricingGroupKey: "silver-dealers",
      };
      const source = fixture([policy, silver]);
      yield* Effect.gen(function* () {
        const policies = yield* CompanyPurchasingPolicies;
        expect(yield* policies.list(policy.storeKey)).toHaveLength(2);
        yield* policies.assign({ account, policy });
        yield* policies.assign({
          account: new CommerceAccount({
            businessUnitId: CommerceBusinessUnitId.make("company-2"),
            customerId: account.customerId,
            registrationId: account.registrationId,
          }),
          policy: silver,
        });
        expect(source.stored.size).toBe(2);
      }).pipe(Effect.provide(source.layer));
    })
);
