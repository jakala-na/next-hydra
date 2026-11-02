import { DateTime, Option } from "effect";
import { describe, expect, it } from "vitest";

import { CommerceLocale } from "../store";
import { orderHistoryInput, orderHistorySearch } from "./history-selection";

describe("Order history URL selection", () => {
  const locale = CommerceLocale.make("fr-FR");

  it("round-trips bookmarkable filters and includes the last UTC calendar day", () => {
    const search = {
      after: "next-page",
      cancellation: "notCancelled",
      from: "2026-10-20",
      fulfillment: "fulfilled",
      number: " R-1001 ",
      payment: "balanceDue",
      purchaseOrderNumber: "PO & 42",
      to: "2026-10-20",
    };
    const input = Option.getOrThrow(orderHistoryInput(locale, search));
    expect(input.stores).toEqual({ _tag: "AllStores" });
    expect(
      input.filters?.createdBefore &&
        DateTime.formatIso(input.filters.createdBefore)
    ).toBe("2026-10-21T00:00:00.000Z");
    const query = orderHistorySearch(input);
    expect({
      number: query.get("number"),
      po: query.get("purchaseOrderNumber"),
      to: query.get("to"),
    }).toEqual({ number: "R-1001", po: "PO & 42", to: "2026-10-20" });
    expect(
      Option.getOrThrow(orderHistoryInput(locale, Object.fromEntries(query)))
    ).toEqual(input);
  });

  it.each([
    { from: "2026-02-30" },
    { to: "nonsense" },
    { from: "2026-10-22", to: "2026-10-21" },
    { payment: ["paid", "pending"] },
    { fulfillment: "paid" },
    { store: "unconfigured-store" },
  ])("rejects invalid URL selection: %j", (search) => {
    expect(Option.isNone(orderHistoryInput(locale, search))).toBeTruthy();
  });

  it("treats blank form controls as no filters and changing filters can start without a cursor", () => {
    const input = Option.getOrThrow(
      orderHistoryInput(locale, { from: "", number: "", payment: "", to: "" })
    );
    expect(orderHistorySearch(input).size).toBe(0);
    expect(input.after).toBeUndefined();
  });
});
