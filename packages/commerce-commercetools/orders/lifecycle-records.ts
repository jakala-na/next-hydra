import type {
  ByProjectKeyRequestBuilder,
  Order,
} from "@commercetools/platform-sdk";
import type { OrderId } from "@repo/commerce-core/domain/order-identity";
import {
  OrderLifecycleCheckpoint,
  OrderLifecycleFailure,
} from "@repo/commerce-core/domain/order-lifecycle";
import { OrderLifecycleRecords } from "@repo/commerce-core/services/order-processing";
import { Effect, Layer, Option, Schema } from "effect";

import { CommercetoolsRestClient } from "../client/rest-client";
import { isConcurrentModification } from "../client/versioned-write";
import {
  customFieldsBuilder,
  customFieldsReader,
  define,
  OrderCustomFields,
} from "../custom-fields";

const checkpointJson = Schema.fromJsonString(
  Schema.toCodecJson(OrderLifecycleCheckpoint)
);
const WorkflowFields = define({
  fields: { orderWorkflow: Schema.optionalKey(checkpointJson) },
  typeKey: OrderCustomFields.typeKey,
});
const failure = (
  orderId: OrderId,
  reason: OrderLifecycleFailure["reason"],
  cause?: unknown
) =>
  new OrderLifecycleFailure({
    cause,
    message: "Order workflow Custom Fields could not be read or saved",
    operation: "order.workflowFields",
    orderId,
    reason,
  });
const checkpointFrom = (order: Order) =>
  customFieldsReader
    .fromRest(WorkflowFields, order.custom)
    .read.pipe(
      Effect.map(
        Option.flatMap((fields) => Option.fromNullishOr(fields.orderWorkflow))
      )
    );

export const orderLifecycleRecordsLayerFrom = (
  api: ByProjectKeyRequestBuilder
) => {
  const read = (id: OrderId) =>
    Effect.tryPromise({
      catch: (cause) => failure(id, "unavailable", cause),
      try: async () => {
        const response = await api
          .orders()
          .withId({ ID: id })
          .get({ queryArgs: { expand: ["custom.type"] } })
          .execute();
        return response.body;
      },
    }).pipe(
      Effect.flatMap((order) =>
        order.id === id ? Effect.succeed(order) : failure(id, "invalidData")
      )
    );
  return Layer.succeed(OrderLifecycleRecords, {
    get: (id) =>
      Effect.gen(function* () {
        const order = yield* read(id);
        return yield* checkpointFrom(order).pipe(
          Effect.map(
            Option.map((checkpoint) => ({
              checkpoint,
              revision: String(order.version),
            }))
          )
        );
      }).pipe(
        Effect.mapError((cause) =>
          Schema.is(OrderLifecycleFailure)(cause)
            ? cause
            : failure(id, "invalidData", cause)
        )
      ),
    save: (id, checkpoint, expected) =>
      Effect.gen(function* () {
        const order = yield* read(id);
        const current = yield* checkpointFrom(order);
        if (Option.isSome(expected) !== Option.isSome(current)) {
          return yield* failure(id, "conflict");
        }
        if (Option.isSome(expected) && Option.isSome(current)) {
          const previous = yield* Schema.encodeEffect(checkpointJson)(
            expected.value.checkpoint
          );
          const present = yield* Schema.encodeEffect(checkpointJson)(
            current.value
          );
          if (previous !== present) {
            return yield* failure(id, "conflict");
          }
        }
        // Use the latest native version when unrelated Order fields changed, including order completion.
        const actions = yield* customFieldsBuilder
          .forType(WorkflowFields)
          .set("orderWorkflow", checkpoint)
          .againstRest(order.custom)
          .toRestUpdateActions();
        if (actions.length === 0) {
          return;
        }
        const result = yield* Effect.tryPromise({
          catch: (cause) =>
            failure(
              id,
              isConcurrentModification(cause) ? "conflict" : "unavailable",
              cause
            ),
          try: async () => {
            const response = await api
              .orders()
              .withId({ ID: id })
              .post({ body: { actions: [...actions], version: order.version } })
              .execute();
            return response.body;
          },
        });
        if (result.id !== id) {
          return yield* failure(id, "invalidData");
        }
      }).pipe(
        Effect.mapError((cause) =>
          Schema.is(OrderLifecycleFailure)(cause)
            ? cause
            : failure(id, "invalidData", cause)
        )
      ),
  });
};
export const orderLifecycleRecordsLayer = Layer.unwrap(
  CommercetoolsRestClient.pipe(
    Effect.map(({ apiRoot }) => orderLifecycleRecordsLayerFrom(apiRoot))
  )
);
