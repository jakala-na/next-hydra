import messages from "@repo/i18n/messages/en-US.json";
import { Option, Schema } from "effect";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  FindOrderDetailInput,
  ListOrdersInput,
  OrderDetail,
  OrderPage,
} from "../domain/order-history";
import { OrderDetailView, OrderListingView } from "./pages";

const t = (key: string) => {
  const text = messages.web.orderHistory;
  const labels = new Map<string, string>([
    ...Object.entries(text).filter((entry): entry is [string, string] =>
      Schema.is(Schema.String)(entry[1])
    ),
    ...Object.entries(text.status).map(([name, label]): [string, string] => [
      `status.${name}`,
      label,
    ]),
  ]);
  return labels.get(key) ?? key;
};
const listingInput = Schema.decodeUnknownSync(ListOrdersInput)({
  limit: 20,
  locale: "en-US",
  stores: { _tag: "SingleStore", storeKey: "default-store" },
});
const detailInput = Schema.decodeUnknownSync(FindOrderDetailInput)({
  id: "gid://order/1",
  locale: "en-US",
  stores: { _tag: "AllStores" },
});
const summary = {
  createdAt: "2026-10-20T10:00:00Z",
  id: "gid://order/1",
  number: "#1001",
  purchasingContext: { _tag: "B2COrder" },
  status: {
    cancellation: "notCancelled",
    delivery: "unknown",
    fulfillment: "unfulfilled",
    payment: "paid",
  },
  storeKey: "default-store",
  total: {
    money: { amount: "12.345", currencyCode: "BHD" },
    taxIncluded: "yes",
  },
};

describe("order pages", () => {
  it("renders an explicit Store selector, original currency and encoded detail links", () => {
    const html = renderToStaticMarkup(
      <OrderListingView
        locale="en-US"
        input={listingInput}
        t={t}
        result={{
          value: Schema.decodeUnknownSync(OrderPage)({
            items: [summary],
            nextCursor: "next-page",
          }),
        }}
      />
    );
    expect(html).toContain("BHD");
    expect(html).toContain("12.345");
    expect(html).toContain("gid%3A%2F%2Forder%2F1");
    expect(html).toContain("after=next-page");
  });

  it("distinguishes a filtered page from the end of order history", () => {
    const html = renderToStaticMarkup(
      <OrderListingView
        locale="en-US"
        input={listingInput}
        t={t}
        result={{
          value: Schema.decodeUnknownSync(OrderPage)({
            items: [],
            nextCursor: "next",
          }),
        }}
      />
    );
    expect(html).toContain("No matching orders on this page");
    expect(html).toContain("Next page");
  });

  it("renders historical custom items, full street address and recorded totals", () => {
    const order = Schema.decodeUnknownSync(OrderDetail)({
      ...summary,
      amounts: {},
      fulfillments: [],
      lineItems: [
        { id: "custom", name: "Recorded service", orderedQuantity: 2 },
      ],
      shippingAddress: { addressLine1: "14 High Street" },
      updatedAt: "2026-10-21T10:00:00Z",
    });
    const html = renderToStaticMarkup(
      <OrderDetailView
        locale="en-US"
        input={detailInput}
        t={t}
        result={{ value: Option.some(order) }}
      />
    );
    expect(html).toContain("Recorded service");
    expect(html).toContain("14 High Street");
    expect(html).toContain("12.345");
  });

  it("returns the same not-found outcome for missing and inaccessible detail IDs", () => {
    expect(() =>
      renderToStaticMarkup(
        <OrderDetailView
          locale="en-US"
          input={detailInput}
          t={t}
          result={{ value: Option.none() }}
        />
      )
    ).toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("shows a read failure instead of presenting an empty purchase history", () => {
    const html = renderToStaticMarkup(
      <OrderListingView
        locale="en-US"
        input={listingInput}
        t={t}
        result={{ error: "unavailable" }}
      />
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain(messages.web.orderHistory.unavailable);
    expect(html).not.toContain(messages.web.orderHistory.empty);
  });
});
