import { describe, expect, it } from "vitest";

import { decodeCommercetoolsOrderEvent } from "./event";

const options = { projectKey: "project", secret: "test-relay-secret" };
const headers = new Headers({ authorization: "Bearer test-relay-secret" });
const body = (overrides = {}) =>
  JSON.stringify({
    notificationType: "Message",
    projectKey: "project",
    resource: { id: "order-1", typeId: "order" },
    type: "OrderCreated",
    ...overrides,
  });
describe("commerce-commercetools order event authentication", () => {
  it("accepts authenticated native order Messages", () => {
    expect(decodeCommercetoolsOrderEvent(headers, body(), options)).toEqual({
      orderId: "order-1",
      status: 202,
      trigger: "created",
    });
  });

  it.each([
    ["OrderPaymentStateChanged", "payment"],
    ["OrderPaymentAdded", "payment"],
    ["OrderShipmentStateChanged", "fulfillment"],
    ["OrderStateChanged", "cancellation"],
    ["OrderEditApplied", "orderChanged"],
    ["ParcelAddedToDelivery", "fulfillment"],
  ])("routes native %s to the %s hook", (type, trigger) => {
    expect(
      decodeCommercetoolsOrderEvent(headers, body({ type }), options)
    ).toEqual({ orderId: "order-1", status: 202, trigger });
  });

  it.each(["PaymentTransactionAdded", "PaymentTransactionStateChanged"])(
    "routes %s through its linked Orders",
    (type) => {
      expect(
        decodeCommercetoolsOrderEvent(
          headers,
          body({ resource: { id: "payment-1", typeId: "payment" }, type }),
          options
        )
      ).toEqual({ paymentId: "payment-1", status: 202 });
    }
  );

  it("acknowledges workflow field updates without dispatching another run", () => {
    expect(
      decodeCommercetoolsOrderEvent(
        headers,
        body({ type: "OrderCustomFieldSet" }),
        options
      )
    ).toEqual({ status: 204 });
  });

  it("rejects another project, unauthenticated relays and non-order resources", () => {
    expect(
      decodeCommercetoolsOrderEvent(new Headers(), body(), options)
    ).toEqual({ status: 401 });
    expect(
      decodeCommercetoolsOrderEvent(
        headers,
        body({ projectKey: "other" }),
        options
      )
    ).toEqual({ status: 403 });
    expect(
      decodeCommercetoolsOrderEvent(
        headers,
        body({ resource: { id: "customer-1", typeId: "customer" } }),
        options
      )
    ).toEqual({ status: 400 });
  });

  it("uses native truncation metadata when a large order Message omits its payload", () => {
    expect(
      decodeCommercetoolsOrderEvent(
        headers,
        body({
          payloadNotIncluded: {
            payloadType: "OrderCreated",
            reason: "Payload too large",
          },
          type: undefined,
        }),
        options
      )
    ).toEqual({ orderId: "order-1", status: 202, trigger: "created" });
  });

  it("acknowledges the configured Subscription destination probe", () => {
    expect(
      decodeCommercetoolsOrderEvent(
        headers,
        body({
          notificationType: "ResourceCreated",
          resource: { id: "subscription-1", typeId: "subscription" },
          type: undefined,
        }),
        options
      )
    ).toEqual({ status: 204 });
  });
});
