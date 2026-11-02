import { describe, expect, it } from "@effect/vitest";
import { OrderId } from "@repo/commerce-core/domain/order-identity";
import { OrderLifecycleCheckpoint } from "@repo/commerce-core/domain/order-lifecycle";
import { OrderLifecycleRecords } from "@repo/commerce-core/services/order-processing";
import { Effect, Option, Schema } from "effect";

import { orderLifecycleRecordsLayerWith } from "./lifecycle-records";

const id = OrderId.make("gid://shopify/Order/123");
const checkpoint = Schema.decodeSync(
  Schema.toCodecJson(OrderLifecycleCheckpoint)
)({
  created: {
    notice: {
      fulfillments: [],
      id,
      lineItems: [],
      locale: "en-US",
      purchasingMode: "b2c",
      recipient: "buyer@example.test",
      total: { amount: "12.345", currencyCode: "BHD" },
    },
    preparedAt: "2026-11-01T10:00:00Z",
    status: "pending",
  },
  stage: "processing",
  workflow: {
    runId: "run-one",
    startedAt: "2026-11-01T10:00:00Z",
    status: "running",
    updatedAt: "2026-11-01T10:00:00Z",
  },
});
const Input = Schema.Struct({
  compareDigest: Schema.NullOr(Schema.String),
  key: Schema.String,
  namespace: Schema.String,
  ownerId: Schema.String,
  type: Schema.String,
  value: Schema.String,
});
type NativeField = {
  readonly compareDigest: string;
  readonly type: string;
  readonly value: string;
};
type NativeResponse =
  | {
      readonly order: {
        readonly id: string;
        readonly metafield: NativeField | null;
      };
    }
  | {
      readonly metafieldsSet: {
        readonly metafields:
          | readonly (NativeField & {
              readonly key: string;
              readonly owner: { readonly id: string };
            })[]
          | null;
        readonly userErrors: readonly {
          readonly code: string;
          readonly message: string;
        }[];
      };
    };
const fixture = () => {
  let stored: { compareDigest: string; type: string; value: string } | null =
    null;
  let revision = 0;
  const writes: (typeof Input.Type)[] = [];
  const layer = orderLifecycleRecordsLayerWith({
    request: (query, variables = {}) =>
      Effect.sync((): NativeResponse => {
        if (query.startsWith("query")) {
          return { order: { id, metafield: stored } };
        }
        const [input] = Schema.decodeUnknownSync(Schema.Array(Input))(
          variables.metafields
        );
        if (!input) {
          return {
            metafieldsSet: {
              metafields: null,
              userErrors: [{ code: "INVALID", message: "Missing field" }],
            },
          };
        }
        if (input.compareDigest !== (stored?.compareDigest ?? null)) {
          return {
            metafieldsSet: {
              metafields: null,
              userErrors: [
                { code: "INVALID_COMPARE_DIGEST", message: "Changed field" },
              ],
            },
          };
        }
        writes.push(input);
        revision += 1;
        stored = {
          compareDigest: `native-revision-${revision}`,
          type: input.type,
          value: input.value,
        };
        return {
          metafieldsSet: {
            metafields: [
              { ...stored, key: input.key, owner: { id: input.ownerId } },
            ],
            userErrors: [],
          },
        };
      }),
  });
  return { layer, writes };
};

describe("Order workflow metafield", () => {
  it.effect("stores metadata directly on the Order using its native ID", () => {
    const f = fixture();
    return Effect.gen(function* () {
      const records = yield* OrderLifecycleRecords;
      expect(Option.isNone(yield* records.get(id))).toBeTruthy();
      yield* records.save(id, checkpoint, Option.none());
      expect(Option.getOrThrow(yield* records.get(id)).checkpoint).toEqual(
        checkpoint
      );
      expect(f.writes[0]).toMatchObject({
        compareDigest: null,
        key: "order_workflow",
        namespace: "$app:commerce",
        ownerId: id,
        type: "json",
      });
    }).pipe(Effect.provide(f.layer));
  });
  it.effect("updates only with the native metafield's compare digest", () => {
    const f = fixture();
    return Effect.gen(function* () {
      const records = yield* OrderLifecycleRecords;
      yield* records.save(id, checkpoint, Option.none());
      const first = yield* records.get(id);
      yield* records.save(
        id,
        { ...checkpoint, stage: "awaitingPayment" },
        first
      );
      expect(f.writes[1]?.compareDigest).toBe("native-revision-1");
      expect(Option.getOrThrow(yield* records.get(id)).checkpoint.stage).toBe(
        "awaitingPayment"
      );
    }).pipe(Effect.provide(f.layer));
  });
  it.effect("rejects stale updates and duplicate inserts", () => {
    const f = fixture();
    return Effect.gen(function* () {
      const records = yield* OrderLifecycleRecords;
      yield* records.save(id, checkpoint, Option.none());
      const first = yield* records.get(id);
      yield* records.save(
        id,
        { ...checkpoint, stage: "awaitingFulfillment" },
        first
      );
      const stale = yield* records
        .save(id, { ...checkpoint, stage: "completed" }, first)
        .pipe(Effect.flip);
      const duplicate = yield* records
        .save(id, checkpoint, Option.none())
        .pipe(Effect.flip);
      expect([stale.reason, duplicate.reason]).toEqual([
        "conflict",
        "conflict",
      ]);
    }).pipe(Effect.provide(f.layer));
  });
});
