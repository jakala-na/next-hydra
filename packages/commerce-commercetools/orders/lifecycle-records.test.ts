import { createApiBuilderFromCtpClient } from "@commercetools/platform-sdk";
import { describe, expect, it } from "@effect/vitest";
import { OrderId } from "@repo/commerce-core/domain/order-identity";
import { OrderLifecycleCheckpoint } from "@repo/commerce-core/domain/order-lifecycle";
import { OrderLifecycleRecords } from "@repo/commerce-core/services/order-processing";
import { Effect, Option, Schema } from "effect";

import { orderLifecycleRecordsLayerFrom } from "./lifecycle-records";

const id = OrderId.make("order-one");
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
const actionsSchema = Schema.Struct({
  actions: Schema.Array(
    Schema.Union([
      Schema.Struct({
        action: Schema.Literal("setCustomField"),
        name: Schema.String,
        value: Schema.Json,
      }),
      Schema.Struct({
        action: Schema.Literal("setCustomType"),
        fields: Schema.Record(Schema.String, Schema.Json),
        type: Schema.Struct({ key: Schema.String }),
      }),
    ])
  ),
  version: Schema.Int,
});
const NativeFields = Schema.Struct({
  checkoutContact: Schema.optionalKey(Schema.String),
  orderWorkflow: Schema.optionalKey(Schema.Json),
});
const fixture = (typeKey = "orderCustomFields") => {
  let version = 1;
  let race = false;
  let fields: typeof NativeFields.Type = {
    checkoutContact: "recorded-contact",
  };
  const writes: (typeof actionsSchema.Type)[] = [];
  const order = () => ({
    custom: {
      fields,
      type: { id: "custom-type", obj: { key: typeKey }, typeId: "type" },
    },
    id,
    version,
  });
  const api = createApiBuilderFromCtpClient({
    execute: async (request: {
      readonly method: string;
      readonly body?: unknown;
    }) => {
      if (request.method === "POST") {
        const body = Schema.decodeUnknownSync(actionsSchema)(request.body);
        if (race) {
          version += 1;
        }
        if (body.version !== version) {
          throw Object.assign(new Error("Order changed"), {
            body: { errors: [{ code: "ConcurrentModification" }] },
            statusCode: 409,
          });
        }
        writes.push(body);
        for (const action of body.actions) {
          switch (action.action) {
            case "setCustomField": {
              Object.assign(fields, { [action.name]: action.value });
              break;
            }
            case "setCustomType": {
              fields = Schema.decodeUnknownSync(NativeFields)(action.fields);
              break;
            }
            default: {
              throw new Error("Unexpected native Order action");
            }
          }
        }
        version += 1;
      }
      return await Promise.resolve({ body: order(), statusCode: 200 });
    },
  }).withProjectKey({ projectKey: "project" });
  return {
    fields: () => fields,
    layer: orderLifecycleRecordsLayerFrom(api),
    race: () => {
      race = true;
    },
    touchOrder: () => {
      version += 1;
    },
    writes,
  };
};

describe("Order workflow Custom Fields", () => {
  it.effect(
    "stores and reads the checkpoint on the Order while preserving checkout fields",
    () => {
      const f = fixture();
      return Effect.gen(function* () {
        const records = yield* OrderLifecycleRecords;
        expect(Option.isNone(yield* records.get(id))).toBeTruthy();
        yield* records.save(id, checkpoint, Option.none());
        const saved = Option.getOrThrow(yield* records.get(id));
        expect(saved.checkpoint).toEqual(checkpoint);
        expect(saved.revision).toBe("2");
        expect({
          checkoutContact: f.fields().checkoutContact,
          workflowIsString: Schema.is(Schema.String)(f.fields().orderWorkflow),
        }).toEqual({
          checkoutContact: "recorded-contact",
          workflowIsString: true,
        });
      }).pipe(Effect.provide(f.layer));
    }
  );
  it.effect("rejects a stale workflow checkpoint", () => {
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
      const error = yield* records
        .save(id, { ...checkpoint, stage: "completed" }, first)
        .pipe(Effect.flip);
      expect(error.reason).toBe("conflict");
      expect(Option.getOrThrow(yield* records.get(id)).checkpoint.stage).toBe(
        "awaitingFulfillment"
      );
    }).pipe(Effect.provide(f.layer));
  });
  it.effect("uses a fresh native version after unrelated Order changes", () => {
    const f = fixture();
    return Effect.gen(function* () {
      const records = yield* OrderLifecycleRecords;
      yield* records.save(id, checkpoint, Option.none());
      const first = yield* records.get(id);
      f.touchOrder();
      yield* records.save(id, { ...checkpoint, stage: "completed" }, first);
      expect(f.writes[1]?.version).toBe(3);
      expect(Option.getOrThrow(yield* records.get(id)).checkpoint.stage).toBe(
        "completed"
      );
    }).pipe(Effect.provide(f.layer));
  });
  it.effect(
    "rejects native version conflicts between reading and writing",
    () => {
      const f = fixture();
      f.race();
      return Effect.gen(function* () {
        const error = yield* (yield* OrderLifecycleRecords)
          .save(id, checkpoint, Option.none())
          .pipe(Effect.flip);
        expect(error.reason).toBe("conflict");
      }).pipe(Effect.provide(f.layer));
    }
  );
  it.effect(
    "preserves an incompatible Custom Type and reports configuration failure",
    () => {
      const f = fixture("another-type");
      return Effect.gen(function* () {
        yield* (yield* OrderLifecycleRecords)
          .save(id, checkpoint, Option.none())
          .pipe(Effect.flip);
        expect(f.writes).toEqual([]);
      }).pipe(Effect.provide(f.layer));
    }
  );
});
