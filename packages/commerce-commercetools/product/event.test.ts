import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { decodeCommercetoolsCatalogEvent } from "./event";

const options = {
  now: 1_793_534_400_000,
  projectKey: "demo",
  secret: "signing-secret",
};
const envelope = (typeId: string, notificationType = "ResourceUpdated") => ({
  data: {
    notificationType,
    projectKey: "demo",
    resource: { id: "resource-1", typeId },
  },
  notificationType,
  projectKey: "demo",
  resourceId: "resource-1",
  resourceTypeId: typeId,
  timestamp: "2026-11-01T12:00:00Z",
});
const headers = (body: string) =>
  new Headers({
    "x-webhook-signature": `sha256=${createHmac("sha256", options.secret).update(`${options.now}.${body}`).digest("hex")}`,
    "x-webhook-source": "commercetools-event-proxy",
    "x-webhook-timestamp": String(options.now),
  });

describe("Connect catalog event receiver", () => {
  it("maps signed native product changes to product cache dependencies", () => {
    for (const notificationType of [
      "ResourceCreated",
      "ResourceUpdated",
      "ResourceDeleted",
    ]) {
      const body = JSON.stringify(envelope("product", notificationType));
      expect(
        decodeCommercetoolsCatalogEvent(headers(body), body, options)
      ).toEqual({
        change: { id: "resource-1", kind: "product" },
        status: 202,
      });
    }
  });

  it("maps category, inventory and price updates and acknowledges unrelated events", () => {
    for (const [typeId, kind] of [
      ["category", "category"],
      ["inventory-entry", "catalog"],
      ["standalone-price", "catalog"],
    ] as const) {
      const body = JSON.stringify(envelope(typeId));
      expect(
        decodeCommercetoolsCatalogEvent(headers(body), body, options).change
      ).toEqual({ kind });
    }
    const body = JSON.stringify(envelope("subscription", "ResourceCreated"));
    expect(
      decodeCommercetoolsCatalogEvent(headers(body), body, options).status
    ).toBe(204);
  });

  it("rejects invalid signatures, stale attempts and mismatched native resources", () => {
    const body = JSON.stringify(envelope("product"));
    expect(
      decodeCommercetoolsCatalogEvent(headers(body), `${body} `, options).status
    ).toBe(401);
    expect(
      decodeCommercetoolsCatalogEvent(headers(body), body, {
        ...options,
        now: options.now + 600_000,
      }).status
    ).toBe(401);
    const mismatched = JSON.stringify({
      ...envelope("product"),
      resourceId: "other",
    });
    expect(
      decodeCommercetoolsCatalogEvent(headers(mismatched), mismatched, options)
        .status
    ).toBe(400);
  });
});
