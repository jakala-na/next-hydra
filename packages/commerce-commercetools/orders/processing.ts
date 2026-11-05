import type {
  ByProjectKeyRequestBuilder,
  Order,
  TaxRate,
} from "@commercetools/platform-sdk";
import type { OrderId } from "@repo/commerce-core/domain/order-identity";
import {
  OrderLifecycleFailure,
  OrderLifecycleSnapshot,
} from "@repo/commerce-core/domain/order-lifecycle";
import { OrderProcessing } from "@repo/commerce-core/services/order-processing";
import { CommerceLocale, storeConfiguration } from "@repo/commerce-core/store";
import { Effect, Layer, Option, Redacted, Schema } from "effect";

import { CommercetoolsRestClient } from "../client/rest-client";
import { isConcurrentModification } from "../client/versioned-write";
import { variantReference } from "../product/variant-reference";
import { orderMoney as money } from "./amounts";

const taxIncluded = (rate: TaxRate | undefined) => {
  if (!rate) {
    return "unknown";
  }
  return rate.includedInPrice ? "yes" : "no";
};
const failure = (orderId: OrderId, cause?: unknown) =>
  new OrderLifecycleFailure({
    cause,
    message: "Order processing is unavailable",
    orderId,
    reason: "unavailable",
  });
export const processingSnapshot = (order: Order) => {
  const store = storeConfiguration.find(
    (item) => item.storeKey === order.store?.key
  );
  const locale = Option.getOrElse(
    Schema.decodeUnknownOption(CommerceLocale)(order.locale),
    () => store?.locale ?? CommerceLocale.make("en-US")
  );
  const name = (value: Record<string, string>) =>
    value[locale] ?? value["en-US"] ?? Object.values(value)[0];
  return Schema.decodeUnknownSync(OrderLifecycleSnapshot)({
    cancelled: order.orderState === "Cancelled",
    fullyShipped:
      order.shipmentState === "Shipped" || order.shipmentState === "Delivered",
    managed: store !== undefined,
    notice: {
      fulfillments: [
        ...(order.shippingInfo?.deliveries ?? []),
        ...(order.shipping ?? []).flatMap(
          (item) => item.shippingInfo.deliveries ?? []
        ),
      ].map((item) => ({
        deliveryStatus: "unknown",
        id: item.id,
        lineItems: item.items.map((line) => ({
          lineItemId: line.id,
          quantity: line.quantity,
        })),
        status: "unknown",
        tracking: item.parcels.flatMap((parcel) =>
          parcel.trackingData
            ? [
                {
                  carrier: parcel.trackingData.carrier,
                  number: parcel.trackingData.trackingId,
                },
              ]
            : []
        ),
      })),
      id: order.id,
      lineItems: [
        ...order.lineItems.map((line) => ({
          id: line.id,
          name: name(line.name),
          orderedQuantity: line.quantity,
          productId: line.productId,
          sku: line.variant.sku,
          total: {
            money: money(line.totalPrice),
            taxIncluded: taxIncluded(line.taxRate),
          },
          variantId: variantReference(line.productId, line.variant.id),
        })),
        ...order.customLineItems.map((line) => ({
          id: line.id,
          name: name(line.name),
          orderedQuantity: line.quantity,
          total: {
            money: money(line.totalPrice),
            taxIncluded: taxIncluded(line.taxRate),
          },
        })),
      ],
      locale,
      number: order.orderNumber,
      purchasingMode: order.businessUnit === undefined ? "b2c" : "b2b",
      recipient:
        order.customerEmail === undefined
          ? undefined
          : Redacted.make(order.customerEmail, { label: "email" }),
      storeKey: order.store?.key,
      total: money(order.taxedPrice?.totalGross ?? order.totalPrice),
    },
    paymentSettled: order.paymentState === "Paid",
  });
};

export const orderProcessingLayerFrom = (api: ByProjectKeyRequestBuilder) => {
  const readNative = (id: OrderId) =>
    Effect.tryPromise({
      catch: (cause) => failure(id, cause),
      try: async () => {
        const response = await api
          .orders()
          .withId({ ID: id })
          .get({ queryArgs: { expand: ["paymentInfo.payments[*]"] } })
          .execute();
        return response.body;
      },
    });
  const snapshotFrom = (order: Order, id: OrderId) =>
    Effect.try({
      catch: (cause) =>
        new OrderLifecycleFailure({
          cause,
          message: "Invalid recorded order",
          orderId: id,
          reason: "invalidData",
        }),
      try: () => processingSnapshot(order),
    });
  const readForProcessing = (id: OrderId) =>
    Effect.gen(function* () {
      const order = yield* readNative(id);
      const snapshot = yield* snapshotFrom(order, id);
      if (!snapshot.managed || snapshot.cancelled || snapshot.paymentSettled) {
        return { order, snapshot };
      }
      const references = order.paymentInfo?.payments ?? [];
      const [reference] = references;
      // Checkout owns one Payment. A Net Terms Charge commits credit, not collected funds.
      if (references.length !== 1 || !reference) {
        return { order, snapshot };
      }
      const payment = reference.obj;
      if (!payment || payment.id !== reference.id) {
        return yield* new OrderLifecycleFailure({
          message:
            "Order payment could not be expanded; verify view_payments access",
          operation: "order.payment.read",
          orderId: id,
          reason: "configuration",
        });
      }
      if (
        payment.paymentMethodInfo.method !== "card" ||
        payment.amountPlanned.currencyCode !== order.totalPrice.currencyCode ||
        payment.amountPlanned.centAmount !== order.totalPrice.centAmount
      ) {
        return { order, snapshot };
      }
      const movements = payment.transactions.filter(
        (transaction) =>
          transaction.state === "Success" &&
          (transaction.type === "Charge" || transaction.type === "Refund")
      );
      if (
        movements.length === 0 ||
        movements.some(
          (transaction) =>
            transaction.amount.currencyCode !== order.totalPrice.currencyCode
        )
      ) {
        return { order, snapshot };
      }
      const collected = movements.reduce(
        (total, transaction) =>
          total +
          (transaction.type === "Refund" ? -1n : 1n) *
            BigInt(transaction.amount.centAmount),
        0n
      );
      if (collected !== BigInt(order.totalPrice.centAmount)) {
        return { order, snapshot };
      }
      const updated = yield* Effect.tryPromise({
        catch: (cause) =>
          new OrderLifecycleFailure({
            cause,
            message: "Order payment state could not be reconciled",
            operation: "order.payment.reconcile",
            orderId: id,
            reason: isConcurrentModification(cause)
              ? "conflict"
              : "unavailable",
          }),
        try: async () => {
          const response = await api
            .orders()
            .withId({ ID: id })
            .post({
              body: {
                actions: [
                  { action: "changePaymentState", paymentState: "Paid" },
                ],
                version: order.version,
              },
            })
            .execute();
          return response.body;
        },
      });
      if (updated.id !== id || updated.paymentState !== "Paid") {
        return yield* new OrderLifecycleFailure({
          message: "Order payment reconciliation returned an invalid order",
          operation: "order.payment.reconcile",
          orderId: id,
          reason: "invalidData",
        });
      }
      return { order: updated, snapshot: yield* snapshotFrom(updated, id) };
    });
  return Layer.succeed(OrderProcessing, {
    close: Effect.fn("CommercetoolsOrderProcessing.close")(function* (
      id: OrderId
    ) {
      const { order, snapshot: current } = yield* readForProcessing(id);
      if (
        !current.managed ||
        current.cancelled ||
        !current.fullyShipped ||
        !current.paymentSettled
      ) {
        return yield* new OrderLifecycleFailure({
          message: "Order is not ready to complete",
          orderId: id,
          reason: "conflict",
        });
      }
      if (order.orderState === "Complete") {
        return;
      }
      yield* Effect.tryPromise({
        catch: (cause) => failure(id, cause),
        try: async () =>
          await api
            .orders()
            .withId({ ID: id })
            .post({
              body: {
                actions: [
                  { action: "changeOrderState", orderState: "Complete" },
                ],
                version: order.version,
              },
            })
            .execute(),
      });
    }),
    read: Effect.fn("CommercetoolsOrderProcessing.read")(function* (
      id: OrderId
    ) {
      const { snapshot } = yield* readForProcessing(id);
      return snapshot;
    }),
  });
};
export const orderProcessingLayer = Layer.unwrap(
  CommercetoolsRestClient.pipe(
    Effect.map(({ apiRoot }) => orderProcessingLayerFrom(apiRoot))
  )
);
