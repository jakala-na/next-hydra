// @vitest-environment node
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FulfillmentAction } from "./actions";
import { FulfillmentAdminPage } from "./page";

const router = {
  back: vi.fn<() => void>(),
  bfcacheId: "test-page",
  forward: vi.fn<() => void>(),
  prefetch: vi.fn<() => void>(),
  push: vi.fn<() => void>(),
  refresh: vi.fn<() => void>(),
  replace: vi.fn<() => void>(),
};

describe("Fulfillment in Admin", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("opens a pending order for packing and shipping without a cursor or order number filter", async () => {
    const base = "https://example.test/api/commerce/fulfillment";
    vi.stubEnv("FULFILLMENT_API_URL", base);
    const order = { id: "order-1", number: "A123" };
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        Response.json({
          items: [{ ...order, createdAt: "2026-12-01T12:00:00Z" }],
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          ...order,
          cancelled: false,
          groups: [
            {
              deliveries: [
                {
                  id: "delivery-1",
                  items: [{ lineItemId: "line-1", quantity: 1 }],
                  parcels: [],
                },
              ],
              id: "group-1",
              lines: [
                {
                  id: "line-1",
                  name: "Jacket",
                  ordered: 2,
                  packed: 1,
                  shipped: 0,
                },
              ],
              name: "Main address",
            },
          ],
          revision: "2",
          writable: true,
        })
      );
    vi.stubGlobal("fetch", fetch);

    const page = await FulfillmentAdminPage({
      accessToken: "test-admin-token",
      canManage: true,
      pack: vi.fn<FulfillmentAction>(),
      searchParams: Promise.resolve({ orderId: order.id }),
      ship: vi.fn<FulfillmentAction>(),
    });
    const html = renderToStaticMarkup(
      <AppRouterContext.Provider value={router}>
        {page}
      </AppRouterContext.Provider>
    );

    expect(fetch.mock.calls.map(([input]) => new Request(input).url)).toEqual([
      `${base}/orders?limit=20`,
      `${base}/orders/order-1?locale=en-US`,
    ]);
    expect(html).toContain("Order A123");
    expect(html).toContain("Pack delivery");
    expect(html).toContain("Ship parcel");
  });
});
