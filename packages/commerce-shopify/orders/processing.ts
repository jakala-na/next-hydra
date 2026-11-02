import "server-only";
import type { OrderId } from "@repo/commerce-core/domain/order-identity";
import {
  OrderLifecycleFailure,
  OrderLifecycleSnapshot,
} from "@repo/commerce-core/domain/order-lifecycle";
import { OrderProcessing } from "@repo/commerce-core/services/order-processing";
import { CommerceLocale, storeConfiguration } from "@repo/commerce-core/store";
import { Effect, Layer, Option, Redacted, Schema } from "effect";

import { ShopifyCompanyAdmin } from "../company/admin";
import { ShopifyStoreAttribution } from "../store-attribution";
import { PageInfo } from "./native";

const Money = Schema.Struct({
  amount: Schema.String,
  currencyCode: Schema.String,
});
const Line = Schema.Struct({
  discountedTotalSet: Schema.Struct({ presentmentMoney: Money }),
  id: Schema.String,
  quantity: Schema.Int,
  sku: Schema.NullOr(Schema.String),
  title: Schema.String,
});
const NativeOrder = Schema.Struct({
  cancelledAt: Schema.NullOr(Schema.String),
  closed: Schema.Boolean,
  currentTotalPriceSet: Schema.Struct({ presentmentMoney: Money }),
  customerLocale: Schema.NullOr(Schema.String),
  displayFinancialStatus: Schema.NullOr(Schema.String),
  displayFulfillmentStatus: Schema.String,
  email: Schema.NullOr(Schema.String),
  fulfillments: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      status: Schema.String,
      trackingInfo: Schema.Array(
        Schema.Struct({
          company: Schema.NullOr(Schema.String),
          number: Schema.NullOr(Schema.String),
          url: Schema.NullOr(Schema.String),
        })
      ),
    })
  ),
  id: Schema.String,
  lineItems: Schema.Struct({ nodes: Schema.Array(Line), pageInfo: PageInfo }),
  name: Schema.String,
  purchasingEntity: Schema.NullOr(Schema.Struct({ __typename: Schema.String })),
  storeAttribution: Schema.NullOr(ShopifyStoreAttribution),
  updatedAt: Schema.String,
});
const lineFields =
  "id title quantity sku discountedTotalSet { presentmentMoney { amount currencyCode } }";
const fields = `id name email customerLocale updatedAt cancelledAt closed displayFinancialStatus displayFulfillmentStatus purchasingEntity { __typename }
 storeAttribution:metafield(namespace:"commerce",key:"store_key") { type value }
 currentTotalPriceSet { presentmentMoney { amount currencyCode } }
 fulfillments { id status trackingInfo { company number url } }
 lineItems(first:100) { nodes { ${lineFields} } pageInfo { hasNextPage endCursor } }`;

const failure = (orderId: OrderId, cause?: unknown) =>
  new OrderLifecycleFailure({
    cause,
    message: "Shopify order processing is unavailable",
    orderId,
    reason: "unavailable",
  });

export const orderProcessingLayerWith = (
  admin: ShopifyCompanyAdmin["Service"]
) => {
  const read = (id: OrderId) =>
    Effect.gen(function* () {
      const response = yield* admin.request(
        `query OrderProcessing($id:ID!) { order(id:$id) { ${fields} } }`,
        { id }
      );
      const { order } = yield* Schema.decodeUnknownEffect(
        Schema.Struct({ order: NativeOrder })
      )(response);
      if (order.id !== id) {
        return yield* failure(id);
      }
      const lines = [...order.lineItems.nodes];
      let page = order.lineItems.pageInfo;
      const seen = new Set<string>();
      while (page.hasNextPage) {
        if (!page.endCursor || seen.has(page.endCursor)) {
          return yield* failure(id);
        }
        seen.add(page.endCursor);
        const data = yield* admin.request(
          `query OrderProcessingLines($id:ID!,$after:String!) { order(id:$id) { id updatedAt lineItems(first:100,after:$after) { nodes { ${lineFields} } pageInfo { hasNextPage endCursor } } } }`,
          { after: page.endCursor, id }
        );
        const next = yield* Schema.decodeUnknownEffect(
          Schema.Struct({
            order: Schema.Struct({
              id: Schema.Literal(id),
              lineItems: NativeOrder.fields.lineItems,
              updatedAt: Schema.Literal(order.updatedAt),
            }),
          })
        )(data);
        lines.push(...next.order.lineItems.nodes);
        page = next.order.lineItems.pageInfo;
      }
      if (new Set(lines.map((item) => item.id)).size !== lines.length) {
        return yield* failure(id);
      }
      const store = storeConfiguration.find(
        (item) => item.storeKey === order.storeAttribution?.value
      );
      const snapshot = yield* Schema.decodeUnknownEffect(
        OrderLifecycleSnapshot
      )({
        cancelled: order.cancelledAt !== null,
        fullyShipped: order.displayFulfillmentStatus === "FULFILLED",
        managed: store !== undefined,
        notice: {
          fulfillments: order.fulfillments
            .filter((item) => item.status === "SUCCESS")
            .map((item) => ({
              deliveryStatus: "unknown",
              id: item.id,
              lineItems: [],
              status: "fulfilled",
              tracking: item.trackingInfo.map((tracking) => ({
                carrier: tracking.company ?? undefined,
                number: tracking.number ?? undefined,
                url: tracking.url ?? undefined,
              })),
            })),
          id,
          lineItems: lines.map((line) => ({
            id: line.id,
            name: line.title,
            orderedQuantity: line.quantity,
            sku: line.sku?.trim() === "" ? undefined : (line.sku ?? undefined),
            total: {
              money: line.discountedTotalSet.presentmentMoney,
              taxIncluded: "unknown",
            },
          })),
          locale: Option.getOrElse(
            Schema.decodeUnknownOption(CommerceLocale)(order.customerLocale),
            () => store?.locale ?? CommerceLocale.make("en-US")
          ),
          number: order.name,
          purchasingMode:
            order.purchasingEntity?.__typename === "PurchasingCompany"
              ? "b2b"
              : "b2c",
          recipient:
            order.email === null
              ? undefined
              : Redacted.make(order.email, { label: "email" }),
          storeKey: order.storeAttribution?.value,
          total: order.currentTotalPriceSet.presentmentMoney,
        },
        paymentSettled: order.displayFinancialStatus === "PAID",
      });
      return { closed: order.closed, snapshot };
    }).pipe(Effect.mapError((cause) => failure(id, cause)));
  return Layer.succeed(OrderProcessing, {
    close: Effect.fn("ShopifyOrderProcessing.close")(function* (id: OrderId) {
      const { snapshot, closed } = yield* read(id);
      if (
        !snapshot.managed ||
        snapshot.cancelled ||
        !snapshot.fullyShipped ||
        !snapshot.paymentSettled
      ) {
        return yield* new OrderLifecycleFailure({
          message: "Order is not ready to close",
          orderId: id,
          reason: "conflict",
        });
      }
      if (closed) {
        return;
      }
      const data = yield* admin
        .request(
          "mutation CloseProcessedOrder($id:ID!) { orderClose(input:{id:$id}) { order { id closed } userErrors { message } } }",
          { id }
        )
        .pipe(Effect.mapError((cause) => failure(id, cause)));
      const result = yield* Schema.decodeUnknownEffect(
        Schema.Struct({
          orderClose: Schema.Struct({
            order: Schema.NullOr(
              Schema.Struct({ closed: Schema.Boolean, id: Schema.String })
            ),
            userErrors: Schema.Array(Schema.Struct({ message: Schema.String })),
          }),
        })
      )(data).pipe(Effect.mapError((cause) => failure(id, cause)));
      if (
        result.orderClose.userErrors.length ||
        result.orderClose.order?.id !== id ||
        !result.orderClose.order?.closed
      ) {
        return yield* failure(id);
      }
    }),
    read: Effect.fn("ShopifyOrderProcessing.read")((id: OrderId) =>
      read(id).pipe(Effect.map((value) => value.snapshot))
    ),
  });
};
export const orderProcessingLayer = Layer.unwrap(
  ShopifyCompanyAdmin.pipe(Effect.map(orderProcessingLayerWith))
);
