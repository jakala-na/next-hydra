import { describe, expect, it } from "@effect/vitest";
import {
  ProductDiscovery,
  ListProductCardsInput,
} from "@repo/commerce-core/product/product-discovery";
import { Effect, Layer, Schema } from "effect";

import {
  companyContextFixture,
  customerAccountFixture,
} from "../testing/customer-account";
import { storefrontFixture } from "../testing/storefront";
import { companyProductDiscoveryLayer } from "./product";

const cards = ProductDiscovery.pipe(
  Effect.flatMap((products) =>
    products.listCards(ListProductCardsInput.make({ limit: 5 }))
  )
);

describe("Shopify company product prices", () => {
  it.effect(
    "asks Shopify for the selected buyer's prices and isolates the response between companies",
    () =>
      Effect.gen(function* () {
        const native = storefrontFixture((request) =>
          Effect.sync(() => {
            const location = Schema.decodeUnknownSync(
              Schema.Struct({
                companyLocationId: Schema.String,
                customerAccessToken: Schema.String,
              })
            )(request.variables.buyer);
            expect(location).toMatchObject({
              customerAccessToken: "customer-token",
            });
            const id =
              location.companyLocationId === "gid://shopify/CompanyLocation/1"
                ? 1
                : 2;
            return {
              products: {
                nodes: [
                  {
                    availableForSale: true,
                    description: "",
                    featuredImage: null,
                    handle: "attachment",
                    id: "product-1",
                    priceRange: {
                      minVariantPrice: {
                        amount: id === 1 ? "150.00" : "165.00",
                        currencyCode: "USD",
                      },
                    },
                    title: "Attachment",
                  },
                ],
                pageInfo: { endCursor: null, hasNextPage: false },
              },
            };
          })
        );
        const first = yield* cards.pipe(
          Effect.provide(
            companyProductDiscoveryLayer.pipe(
              Layer.provideMerge(
                Layer.mergeAll(
                  native,
                  customerAccountFixture(),
                  companyContextFixture()
                )
              )
            )
          )
        );
        const second = yield* cards.pipe(
          Effect.provide(
            companyProductDiscoveryLayer.pipe(
              Layer.provideMerge(
                Layer.mergeAll(
                  native,
                  customerAccountFixture(),
                  companyContextFixture("gid://shopify/CompanyLocation/2")
                )
              )
            )
          )
        );
        expect([
          first[0]?.startingPrice?.centAmount,
          second[0]?.startingPrice?.centAmount,
        ]).toEqual([15_000, 16_500]);
      })
  );
});

describe("search audience contract", () => {
  it.effect(
    "does not advertise public search pricing for a company-scoped catalog",
    () =>
      Effect.gen(function* () {
        const discovery = yield* ProductDiscovery;
        const failure = yield* discovery.searchAudience().pipe(Effect.flip);
        expect(failure).toMatchObject({
          _tag: "ProductDiscoveryFailure",
          operation: "searchAudience",
        });
      }).pipe(
        Effect.provide(
          companyProductDiscoveryLayer.pipe(
            Layer.provideMerge(
              Layer.mergeAll(
                storefrontFixture(() =>
                  Effect.die("Search does not query native products")
                ),
                customerAccountFixture(),
                companyContextFixture()
              )
            )
          )
        )
      )
  );
});
