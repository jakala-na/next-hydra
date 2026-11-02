import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer, Option, Redacted, Schema } from "effect";
import { TestClock } from "effect/testing";

import { OrderId } from "../../domain/order-identity";
import {
  OrderLifecycleFailure,
  OrderLifecycleSnapshot,
} from "../../domain/order-lifecycle";
import type { OrderLifecycleCheckpoint } from "../../domain/order-lifecycle";
import { OrderAccessLinks } from "../../services/order-access-links";
import {
  OrderEmails,
  OrderLifecycleRecords,
  OrderProcessing,
} from "../../services/order-processing";
import type { VersionedOrderLifecycle } from "../../services/order-processing";
import { processOrder } from "./process-order";

const id = OrderId.make("order-1");
const snapshot = (overrides: Partial<OrderLifecycleSnapshot> = {}) =>
  Schema.decodeUnknownSync(Schema.toCodecJson(OrderLifecycleSnapshot))({
    cancelled: false,
    fullyShipped: false,
    managed: true,
    notice: {
      fulfillments: [],
      id,
      lineItems: [],
      locale: "en-US",
      number: "R-1001",
      purchasingMode: "b2c",
      recipient: "buyer@example.test",
      storeKey: "origin",
      total: { amount: "12.345", currencyCode: "BHD" },
    },
    paymentSettled: false,
    ...overrides,
  });
const fixture = () => {
  let current = snapshot();
  let record: VersionedOrderLifecycle | undefined;
  let revision = 0;
  let closes = 0;
  let failSend = false;
  const sends: { kind: string; amount: string; key: string }[] = [];
  const urls: string[] = [];
  const layer = Layer.mergeAll(
    Layer.succeed(OrderAccessLinks, {
      issue: () =>
        Effect.sync(() => {
          const url = `https://shop.example.test/order/access?token=token-${urls.length}`;
          urls.push(url);
          return Redacted.make(url, { label: "orderAccessUrl" });
        }),
      verify: () => Effect.succeed(Option.none()),
    }),
    Layer.succeed(OrderProcessing, {
      close: () =>
        Effect.sync(() => {
          closes += 1;
        }),
      read: () => Effect.sync(() => current),
    }),
    Layer.succeed(OrderLifecycleRecords, {
      get: () => Effect.sync(() => Option.fromNullishOr(record)),
      save: (_id, checkpoint: OrderLifecycleCheckpoint, previous) =>
        Effect.gen(function* () {
          if (Option.getOrUndefined(previous)?.revision !== record?.revision) {
            return yield* new OrderLifecycleFailure({
              message: "Stale checkpoint",
              orderId: id,
              reason: "conflict",
            });
          }
          revision += 1;
          record = { checkpoint, revision: String(revision) };
        }),
    }),
    Layer.succeed(OrderEmails, {
      send: (kind, notice, key) =>
        Effect.gen(function* () {
          sends.push({ amount: notice.total.amount, key, kind });
          if (failSend) {
            return yield* new OrderLifecycleFailure({
              message: "Temporary mail failure",
              orderId: id,
              reason: "unavailable",
            });
          }
          return "sent" as const;
        }),
    })
  );
  return {
    checkpoint: () => record?.checkpoint,
    closes: () => closes,
    failSend: (value: boolean) => {
      failSend = value;
    },
    layer,
    sends,
    set: (next: OrderLifecycleSnapshot) => {
      current = next;
    },
    urls,
  };
};
describe("order lifecycle", () => {
  it.effect(
    "confirms once, waits for shipment, then waits for B2B payment before completion",
    () => {
      const f = fixture();
      return Effect.gen(function* () {
        const stages = [yield* processOrder(id), yield* processOrder(id)];
        f.set(snapshot({ fullyShipped: true }));
        stages.push(yield* processOrder(id), yield* processOrder(id));
        const closesBeforePayment = f.closes();
        f.set(snapshot({ fullyShipped: true, paymentSettled: true }));
        stages.push(yield* processOrder(id), yield* processOrder(id));
        expect(stages).toEqual([
          "awaitingFulfillment",
          "awaitingFulfillment",
          "awaitingPayment",
          "awaitingPayment",
          "completed",
          "completed",
        ]);
        expect(closesBeforePayment).toBe(0);
        expect(f.closes()).toBe(1);
        expect(f.sends.map((item) => item.kind)).toEqual([
          "created",
          "shipped",
        ]);
        expect(f.sends.map((item) => item.key)).toEqual([
          "order-created:order-1",
          "order-shipped:order-1",
        ]);
      }).pipe(Effect.provide(f.layer));
    }
  );
  it.effect("does not complete a paid order until shipment is recorded", () => {
    const f = fixture();
    f.set(snapshot({ paymentSettled: true }));
    return Effect.gen(function* () {
      expect(yield* processOrder(id)).toBe("awaitingFulfillment");
      expect(f.closes()).toBe(0);
    }).pipe(Effect.provide(f.layer));
  });
  it.effect(
    "stops on cancellation without a shipped email or a close command",
    () => {
      const f = fixture();
      return Effect.gen(function* () {
        yield* processOrder(id);
        f.set(
          snapshot({
            cancelled: true,
            fullyShipped: true,
            paymentSettled: true,
          })
        );
        expect(yield* processOrder(id)).toBe("cancelled");
        expect(f.sends.map((item) => item.kind)).toEqual(["created"]);
        expect(f.closes()).toBe(0);
      }).pipe(Effect.provide(f.layer));
    }
  );
  it.effect("ignores orders outside the configured storefront scope", () => {
    const f = fixture();
    f.set(snapshot({ managed: false }));
    return Effect.gen(function* () {
      expect(yield* processOrder(id)).toBe("ignored");
      expect(f.sends).toEqual([]);
      expect(f.closes()).toBe(0);
    }).pipe(Effect.provide(f.layer));
  });
  it.effect(
    "persists pending email content and reuses it after a delivery failure",
    () => {
      const f = fixture();
      f.failSend(true);
      return Effect.gen(function* () {
        yield* processOrder(id).pipe(Effect.flip);
        expect(f.checkpoint()?.created?.status).toBe("pending");
        const pendingUrl = f.checkpoint()?.created?.notice.detailUrl;
        f.failSend(false);
        const next = snapshot();
        f.set({
          ...next,
          notice: {
            ...next.notice,
            total: { ...next.notice.total, amount: "99" },
          },
        });
        yield* processOrder(id);
        expect(f.sends.map((item) => item.amount)).toEqual([
          "12.345",
          "12.345",
        ]);
        expect(f.sends[0]?.key).toBe(f.sends[1]?.key);
        expect(f.urls).toHaveLength(1);
        expect(f.checkpoint()?.created?.notice.detailUrl).toEqual(pendingUrl);
      }).pipe(Effect.provide(f.layer));
    }
  );
});

it.effect("does not issue email order access for a company purchase", () => {
  const f = fixture();
  const current = snapshot();
  f.set({ ...current, notice: { ...current.notice, purchasingMode: "b2b" } });
  return Effect.gen(function* () {
    yield* processOrder(id);
    expect(f.urls).toEqual([]);
    expect(f.checkpoint()?.created?.notice.detailUrl).toBeUndefined();
  }).pipe(Effect.provide(f.layer));
});

it.effect(
  "stops uncertain email replay before the provider deduplication window expires",
  () => {
    const f = fixture();
    f.failSend(true);
    return Effect.gen(function* () {
      yield* processOrder(id).pipe(Effect.flip);
      yield* TestClock.adjust("23 hours");
      const error = yield* processOrder(id).pipe(Effect.flip);
      expect(error.reason).toBe("configuration");
      expect(f.sends).toHaveLength(1);
    }).pipe(Effect.provide(f.layer));
  }
);
