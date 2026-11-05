import { expect, it } from "@effect/vitest";
import { OrderId } from "@repo/commerce-core/domain/order-identity";
import { OrderProcessing } from "@repo/commerce-core/services/order-processing";
import { Effect } from "effect";
import type { Schema } from "effect";

import { orderProcessingLayerWith } from "./processing";

const id = OrderId.make("gid://shopify/Order/1");
const money = { amount: "12.345", currencyCode: "BHD" };
const line = {
  discountedTotalSet: { presentmentMoney: money },
  id: "line-1",
  quantity: 2,
  sku: "",
  title: "Recorded merchandise",
};
const order = (overrides: Record<string, Schema.Json> = {}) => ({
  cancelledAt: null,
  closed: false,
  createdAt: "2026-11-01T10:00:00Z",
  currentTotalPriceSet: { presentmentMoney: money },
  customerLocale: "en-US",
  displayFinancialStatus: "PAID",
  displayFulfillmentStatus: "FULFILLED",
  email: "buyer@example.test",
  fulfillments: [
    {
      id: "delivery-1",
      status: "SUCCESS",
      trackingInfo: [{ company: "Carrier", number: "TRACK", url: null }],
    },
  ],
  id,
  lineItems: {
    nodes: [line],
    pageInfo: { endCursor: null, hasNextPage: false },
  },
  name: "#1001",
  paymentTerms: null,
  purchasingEntity: null,
  storeAttribution: { type: "single_line_text_field", value: "default-store" },
  updatedAt: "2026-11-01T10:00:00Z",
  ...overrides,
});
it.effect(
  "reads historical prices and tracking and confirms native closure",
  () => {
    const mutations: string[] = [];
    return Effect.gen(function* () {
      const processing = yield* OrderProcessing;
      const notice = yield* processing.notice(id);
      expect(notice.total).toEqual(money);
      expect(notice.lineItems[0]?.sku).toBeUndefined();
      expect(notice.fulfillments[0]?.tracking[0]?.number).toBe("TRACK");
      yield* processing.close(id);
      expect(mutations).toHaveLength(1);
    }).pipe(
      Effect.provide(
        orderProcessingLayerWith({
          request: (query) =>
            Effect.succeed<Record<string, Schema.Json>>(
              query.includes("mutation")
                ? (mutations.push(query),
                  {
                    orderClose: { order: { closed: true, id }, userErrors: [] },
                  })
                : { order: order() }
            ),
        })
      )
    );
  }
);
it.effect(
  "does not close a shipped order with outstanding payment terms",
  () => {
    let writes = 0;
    return Effect.gen(function* () {
      expect(yield* (yield* OrderProcessing).close(id)).toMatchObject({
        closed: false,
        deferredPayment: true,
        paymentSettled: false,
      });
      expect(writes).toBe(0);
    }).pipe(
      Effect.provide(
        orderProcessingLayerWith({
          request: (query) =>
            Effect.sync(() => {
              if (query.includes("mutation")) {
                writes += 1;
              }
              return {
                order: order({
                  displayFinancialStatus: "PENDING",
                  paymentTerms: { __typename: "PaymentTerms" },
                }),
              };
            }),
        })
      )
    );
  }
);
it.effect("exhausts line pages and rejects a changed snapshot", () => {
  let queries = 0;
  return Effect.gen(function* () {
    yield* (yield* OrderProcessing).notice(id).pipe(Effect.flip);
    expect(queries).toBe(2);
  }).pipe(
    Effect.provide(
      orderProcessingLayerWith({
        request: () =>
          Effect.sync(() => {
            queries += 1;
            return queries === 1
              ? {
                  order: order({
                    lineItems: {
                      nodes: [line],
                      pageInfo: { endCursor: "next", hasNextPage: true },
                    },
                  }),
                }
              : {
                  order: {
                    id,
                    lineItems: {
                      nodes: [],
                      pageInfo: { endCursor: null, hasNextPage: false },
                    },
                    updatedAt: "2026-11-01T11:00:00Z",
                  },
                };
          }),
      })
    )
  );
});
it.effect("does not manage an order without recorded Store attribution", () =>
  Effect.gen(function* () {
    expect((yield* (yield* OrderProcessing).read(id)).managed).toBeFalsy();
  }).pipe(
    Effect.provide(
      orderProcessingLayerWith({
        request: () =>
          Effect.succeed({ order: order({ storeAttribution: null }) }),
      })
    )
  )
);
