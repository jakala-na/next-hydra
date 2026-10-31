import { createApiBuilderFromCtpClient } from "@commercetools/platform-sdk";
import { ClientBuilder } from "@commercetools/ts-client";
import { describe, expect, it } from "@effect/vitest";
import { loadCatalog } from "@repo/commerce-core/catalog/files";
import { Effect, Schema } from "effect";

import { makeCatalogDestination } from "./destination";
import { discountKey, productDraft, selectionKey } from "./mapping";
import { productTypes } from "./schema";

const source = loadCatalog("b2c").products.find(
  ({ key }) => key === "outdoor-insulated-bottle"
);
if (source === undefined) {
  throw new Error("Missing catalog bottle");
}
const bottle = source;
const target = {
  discountId: "discount-1",
  distributionChannelId: "distribution-1",
};

const selection = () => ({ id: "selection-1", mode: "Individual", version: 1 });
const list = (results: readonly Schema.Json[]) => ({ results });
const respond = (body: Schema.Json) => Response.json(body);

const fixture = (
  options: {
    readonly channels?: boolean;
    readonly foreign?: boolean;
    readonly extraPrice?: boolean;
    readonly loseCreateResponse?: boolean;
  } = {}
) => {
  const writes: { path: string; body: Schema.Json }[] = [];
  const categories = new Map<
    string,
    { id: string; key: string; externalId: string; version: number }
  >();
  let productExists = options.foreign ?? false;
  let ambiguous = options.loseCreateResponse ?? false;
  let selectionExists = false;
  let discountExists = false;
  let assigned = false;
  let inventoryExists = false;
  let quantity = 0;
  let productVersion = 1;
  const draft = productDraft("b2c", bottle, target);
  const nativeProduct = () => ({
    id: "product-1",
    masterData: {
      staged: {
        categories: [],
        masterVariant: {
          ...draft.masterVariant,
          id: 1,
          key: options.foreign ? "someone-else" : draft.masterVariant?.key,
          prices: [
            ...(draft.masterVariant?.prices ?? []),
            ...(options.extraPrice
              ? [
                  {
                    key: "company-price",
                    channel: { id: "company-channel", typeId: "channel" },
                    value: { centAmount: 999, currencyCode: "USD" },
                  },
                ]
              : []),
          ],
        },
        variants: [],
      },
    },
    productType: { id: "type-outdoor-product", typeId: "product-type" },
    version: productVersion,
  });
  const inventory = () => ({
    id: "inventory-1",
    quantityOnStock: quantity,
    version: 1,
  });
  // oxlint-disable-next-line complexity -- The native SDK fixture keeps its HTTP resource routes together.
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(new Request(input).url);
    const path = url.pathname.replace("/test", "");
    const method = init?.method ?? "GET";
    if (method === "POST") {
      const body = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))(
        await new Response(init?.body).text()
      );
      writes.push({ body, path });
      if (path === "/categories") {
        const input = Schema.decodeUnknownSync(
          Schema.Struct({ externalId: Schema.String, key: Schema.String })
        )(body);
        const category = {
          ...input,
          id: `category-${categories.size + 1}`,
          version: 1,
        };
        categories.set(input.key, category);
        return respond(category);
      }
      if (path.startsWith("/categories/")) {
        const category = [...categories.values()].find(
          ({ id }) => path === `/categories/${id}`
        );
        if (category === undefined) {
          throw new Error("Missing category");
        }
        return respond({ ...category, version: category.version + 1 });
      }
      if (path === "/products") {
        productExists = true;
        if (ambiguous) {
          ambiguous = false;
          return new Response("response lost", { status: 503 });
        }
        return respond(Schema.decodeUnknownSync(Schema.Json)(nativeProduct()));
      }
      if (path === "/products/product-1") {
        productVersion += 1;
        return respond(Schema.decodeUnknownSync(Schema.Json)(nativeProduct()));
      }
      if (path === "/product-selections") {
        selectionExists = true;
        return respond(selection());
      }
      if (path === "/product-selections/selection-1") {
        assigned = true;
        return respond(selection());
      }
      if (path === "/product-discounts") {
        discountExists = true;
        return respond({ id: "discount-1" });
      }
      if (path.startsWith("/inventory")) {
        inventoryExists = true;
        const parsed = Schema.decodeUnknownSync(
          Schema.Struct({
            actions: Schema.optional(
              Schema.Array(Schema.Struct({ quantity: Schema.Number }))
            ),
            quantityOnStock: Schema.optional(Schema.Number),
          })
        )(body);
        quantity =
          parsed.quantityOnStock ?? parsed.actions?.[0]?.quantity ?? quantity;
        return respond(inventory());
      }
      if (path === "/stores/key=default-store") {
        return respond({ id: "store-1", version: 2 });
      }
      throw new Error(`Unexpected native write ${path}`);
    }
    if (path === "/stores/key=default-store") {
      return respond({
        distributionChannels: [{ id: "distribution-1" }],
        id: "store-1",
        productSelections: [],
        supplyChannels: options.channels === false ? [] : [{ id: "supply-1" }],
        version: 1,
      });
    }
    if (path === "/categories") {
      const key = url.searchParams.get("where")?.match(/^key="(?<key>.*)"$/u)
        ?.groups?.key;
      return respond(
        list(
          [...categories.values()].filter((category) => category.key === key)
        )
      );
    }
    if (path === "/product-types") {
      const key = url.searchParams.get("where")?.match(/^key="(?<key>.*)"$/u)
        ?.groups?.key;
      return respond(
        list(
          Schema.decodeUnknownSync(Schema.Array(Schema.Json))(
            productTypes
              .filter((type) => type.key === key)
              .map((type) => ({ ...type, id: `type-${type.key}` }))
          )
        )
      );
    }
    if (path === "/product-types/key=outdoor-product") {
      return respond({ id: "type-outdoor-product" });
    }
    if (path === "/product-selections") {
      return respond(list(selectionExists ? [selection()] : []));
    }
    if (path === "/product-selections/selection-1") {
      return respond(selection());
    }
    if (path === "/product-selections/selection-1/products") {
      return respond(list(assigned ? [{ product: { id: "product-1" } }] : []));
    }
    if (path === "/product-discounts") {
      return respond(
        list(
          discountExists
            ? [
                {
                  id: "discount-1",
                  isActive: true,
                  key: discountKey("b2c"),
                  predicate: loadCatalog("b2c")
                    .products.flatMap(({ variants }) =>
                      variants.map(({ sku }) => `sku = ${JSON.stringify(sku)}`)
                    )
                    .join(" or "),
                  value: { type: "external" },
                },
              ]
            : []
        )
      );
    }
    if (path === "/products") {
      return respond(
        list(
          productExists
            ? [Schema.decodeUnknownSync(Schema.Json)(nativeProduct())]
            : []
        )
      );
    }
    if (path === "/products/product-1") {
      return respond(Schema.decodeUnknownSync(Schema.Json)(nativeProduct()));
    }
    if (path === "/inventory") {
      return respond(list(inventoryExists ? [inventory()] : []));
    }
    throw new Error(`Unexpected native read ${path}`);
  };
  const sdk = new ClientBuilder()
    .withHttpMiddleware({
      enableRetry: false,
      host: "https://api.example.test",
      httpClient: fetcher,
    })
    .build();
  const destination = makeCatalogDestination(
    Effect.succeed({
      apiRoot: createApiBuilderFromCtpClient(sdk).withProjectKey({
        projectKey: "test",
      }),
      storeKey: "default-store",
      distributionChannelId: "distribution-1",
      supplyChannelId: "supply-1",
    })
  );
  return { destination, writes };
};

describe("Commercetools catalog destination through the native SDK", () => {
  it.effect(
    "creates catalog visibility, inventory and related references before publishing",
    () =>
      Effect.gen(function* () {
        const { destination, writes } = fixture();
        yield* destination.ensureDefinitions("b2c");
        const selection = yield* destination.ensureSelection("b2c");
        const id = yield* destination.upsertProduct("b2c", bottle);
        yield* destination.completeProduct(
          "b2c",
          bottle,
          id,
          selection,
          ["related-1"],
          []
        );
        yield* destination.completeProduct(
          "b2c",
          bottle,
          id,
          selection,
          ["related-1"],
          []
        );
        expect(
          ["/products", "/inventory"].map(
            (route) => writes.filter(({ path }) => path === route).length
          )
        ).toEqual([1, 1]);
        expect(
          writes.filter(
            ({ path }) => path === "/product-selections/selection-1"
          )
        ).toHaveLength(1);
        expect(
          writes.find(({ path }) => path === "/product-selections")?.body
        ).toMatchObject({ key: selectionKey("b2c") });
        const publish = writes.findIndex(({ body }) =>
          JSON.stringify(body).includes('"action":"publish"')
        );
        expect(publish).toBeGreaterThan(
          writes.findIndex(({ path }) => path === "/inventory")
        );
        expect(
          writes.some(({ body }) =>
            JSON.stringify(body).includes('"related-1"')
          )
        ).toBeTruthy();
      })
  );
  it.effect(
    "upserts category translations and maps product category keys to native references",
    () =>
      Effect.gen(function* () {
        const { destination, writes } = fixture();
        const [category] = loadCatalog("b2c").categories;
        if (category === undefined) {
          return yield* Effect.die("Missing category");
        }
        const first = yield* destination.upsertCategory("b2c", category);
        expect(yield* destination.upsertCategory("b2c", category)).toBe(first);
        expect(
          writes.filter(({ path }) => path === "/categories")
        ).toHaveLength(1);
        expect(
          writes.find(({ path }) => path === "/categories")?.body
        ).toMatchObject({
          key: category.key,
          name: { "fr-FR": category.translations["fr-FR"]?.title },
        });
      })
  );
  it.effect(
    "recovers an ambiguous creation by key and reuses the existing product",
    () =>
      Effect.gen(function* () {
        const { destination, writes } = fixture({ loseCreateResponse: true });
        yield* destination.ensureSelection("b2c");
        const first = yield* Effect.result(
          destination.upsertProduct("b2c", bottle)
        );
        expect(first._tag).toBe("Failure");
        expect(yield* destination.upsertProduct("b2c", bottle)).toBe(
          "product-1"
        );
        expect(writes.filter(({ path }) => path === "/products")).toHaveLength(
          1
        );
      })
  );
  it.effect(
    "refuses unrelated products and stores without stock channels",
    () =>
      Effect.gen(function* () {
        const foreign = fixture({ foreign: true });
        yield* foreign.destination.ensureSelection("b2c");
        expect(
          (yield* Effect.result(
            foreign.destination.upsertProduct("b2c", bottle)
          ))._tag
        ).toBe("Failure");
        expect(
          foreign.writes.some(({ path }) => path.startsWith("/products"))
        ).toBeFalsy();
        const unconfigured = fixture({ channels: false });
        expect(
          (yield* Effect.result(
            unconfigured.destination.ensureDefinitions("b2c")
          ))._tag
        ).toBe("Failure");
        expect(unconfigured.writes).toHaveLength(0);
      })
  );
});

it.effect(
  "preserves separately managed company prices when product content is reimported",
  () =>
    Effect.gen(function* () {
      const target = fixture({ extraPrice: true });
      yield* target.destination.ensureSelection("b2c");
      yield* target.destination.upsertProduct("b2c", bottle);
      yield* target.destination.upsertProduct("b2c", bottle);
      const updates = target.writes.filter(
        ({ path }) => path === "/products/product-1"
      );
      expect(JSON.stringify(updates)).toContain("company-price");
      expect(JSON.stringify(updates)).toContain("company-channel");
    })
);
