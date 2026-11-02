import messages from "@repo/i18n/messages/en-US.json";
import { Option, Schema } from "effect";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  FindOrderDetailInput,
  ListOrdersInput,
  OrderDetail,
  OrderPage,
} from "../domain/order-history";
import { orderHistoryInput, orderHistorySearch } from "./history-selection";
import { OrderDetailView, OrderListingView } from "./pages";

const roots: ReturnType<typeof createRoot>[] = [];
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

const mountHistory = (input: ListOrdersInput) => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  const render = (selection: ListOrdersInput) => {
    act(() => {
      root.render(
        <OrderListingView
          locale="en-US"
          input={selection}
          t={t}
          result={{ value: { items: [] } }}
        />
      );
    });
  };
  const form = () => {
    const element = container.querySelector("form");
    if (!element) {
      throw new Error("Expected the Order history search form");
    }
    return element;
  };
  render(input);
  return { form, render };
};

describe("order pages", () => {
  beforeAll(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  });
  afterEach(() => {
    act(() => {
      for (const root of roots.splice(0)) {
        root.unmount();
      }
    });
    document.body.replaceChildren();
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("reflects the active URL selection when filters are cleared during client navigation", () => {
    const active = Option.getOrThrow(
      orderHistoryInput(listingInput.locale, {
        number: "R-1001",
        purchaseOrderNumber: "PO-42",
        from: "2026-10-20",
        to: "2026-10-21",
        payment: "paid",
        fulfillment: "fulfilled",
        cancellation: "notCancelled",
      })
    );
    const { form, render } = mountHistory(active);
    expect(Object.fromEntries(new FormData(form()))).toMatchObject({
      payment: "paid",
      number: "R-1001",
      to: "2026-10-21",
    });
    render(Option.getOrThrow(orderHistoryInput(listingInput.locale, {})));
    expect(Object.fromEntries(new FormData(form()))).toEqual({
      store: "",
      number: "",
      purchaseOrderNumber: "",
      from: "",
      to: "",
      payment: "",
      fulfillment: "",
      cancellation: "",
    });
  });

  it("accepts editing an applied date range to an earlier valid range", () => {
    const active = Option.getOrThrow(
      orderHistoryInput(listingInput.locale, {
        from: "2026-10-20",
        to: "2026-10-21",
      })
    );
    const { form } = mountHistory(active);
    const start = form().querySelector<HTMLInputElement>('[name="from"]');
    const end = form().querySelector<HTMLInputElement>('[name="to"]');
    if (!start || !end) {
      throw new Error("Expected the Order date controls");
    }
    start.value = "2026-10-01";
    end.value = "2026-10-05";
    expect(form().checkValidity()).toBeTruthy();
    const selected = Option.getOrThrow(
      orderHistoryInput(
        listingInput.locale,
        Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.String))(
          Object.fromEntries(new FormData(form()))
        )
      )
    );
    expect(Object.fromEntries(orderHistorySearch(selected))).toEqual({
      from: "2026-10-01",
      to: "2026-10-05",
    });
  });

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
    expect(html).toContain("No matching orders found yet");
    expect(html).toContain("Continue searching");
  });

  it("preserves filters in detail and pagination links while the search form starts a fresh page", () => {
    const input = Schema.decodeUnknownSync(ListOrdersInput)({
      ...listingInput,
      after: "current-page",
      filters: {
        number: "R-1001",
        purchaseOrderNumber: "PO & 42",
        payment: "pending",
        createdFrom: "2026-10-20T00:00:00Z",
        createdBefore: "2026-10-22T00:00:00Z",
      },
    });
    const html = renderToStaticMarkup(
      <OrderListingView
        locale="en-US"
        input={input}
        t={t}
        result={{
          value: Schema.decodeUnknownSync(OrderPage)({
            items: [
              { ...summary, number: "R-1001", purchaseOrderNumber: "PO & 42" },
            ],
            nextCursor: "next-page",
          }),
        }}
      />
    );
    const document = new DOMParser().parseFromString(html, "text/html");
    const form = document.querySelector("form");
    const values = form ? Object.fromEntries(new FormData(form)) : {};
    expect(values).toMatchObject({
      number: "R-1001",
      purchaseOrderNumber: "PO & 42",
      from: "2026-10-20",
      to: "2026-10-21",
      payment: "pending",
    });
    expect(form?.querySelector('[name="after"]')).toBeNull();
    const detail = new URL(
      document.querySelector("tbody a")?.getAttribute("href") ?? "",
      "https://example.test"
    );
    const next = new URL(
      [...document.querySelectorAll("a")]
        .find((link) => link.textContent === "Next page")
        ?.getAttribute("href") ?? "",
      "https://example.test"
    );
    expect(Object.fromEntries(detail.searchParams)).toMatchObject({
      after: "current-page",
      number: "R-1001",
      purchaseOrderNumber: "PO & 42",
      from: "2026-10-20",
      to: "2026-10-21",
      payment: "pending",
    });
    expect(Object.fromEntries(next.searchParams)).toEqual({
      ...Object.fromEntries(detail.searchParams),
      after: "next-page",
    });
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
        history={Schema.decodeUnknownSync(ListOrdersInput)({
          ...listingInput,
          after: "current-page",
          filters: { purchaseOrderNumber: "PO-42", payment: "pending" },
        })}
        t={t}
        result={{ value: Option.some(order) }}
      />
    );
    expect(html).toContain("Recorded service");
    expect(html).toContain("14 High Street");
    expect(html).toContain("12.345");
    expect(html).toContain(
      "after=current-page&amp;purchaseOrderNumber=PO-42&amp;payment=pending"
    );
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
