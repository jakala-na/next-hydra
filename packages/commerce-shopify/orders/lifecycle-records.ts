import type { OrderId } from "@repo/commerce-core/domain/order-identity";
import {
  OrderLifecycleCheckpoint,
  OrderLifecycleFailure,
} from "@repo/commerce-core/domain/order-lifecycle";
import { OrderLifecycleRecords } from "@repo/commerce-core/services/order-processing";
import { Effect, Layer, Option, Schema } from "effect";

import { ShopifyCompanyAdmin } from "../company/admin";

const namespace = "$app:commerce";
const key = "order_workflow";
const checkpointJson = Schema.fromJsonString(
  Schema.toCodecJson(OrderLifecycleCheckpoint)
);
const Field = Schema.Struct({
  compareDigest: Schema.NonEmptyString,
  type: Schema.Literal("json"),
  value: Schema.String,
});
const failure = (
  orderId: OrderId,
  reason: OrderLifecycleFailure["reason"],
  cause?: unknown
) =>
  new OrderLifecycleFailure({
    cause,
    message: "Shopify Order workflow metafield could not be read or saved",
    operation: "order.workflowMetafield",
    orderId,
    reason,
  });

export const orderLifecycleRecordsLayerWith = (
  admin: ShopifyCompanyAdmin["Service"]
) =>
  Layer.succeed(OrderLifecycleRecords, {
    get: (id) =>
      Effect.gen(function* () {
        const data = yield* admin.request(
          `query OrderWorkflow($id:ID!) { order(id:$id) { id metafield(namespace:"${namespace}",key:"${key}") { type value compareDigest } } }`,
          { id }
        );
        const { order } = yield* Schema.decodeUnknownEffect(
          Schema.Struct({
            order: Schema.Struct({
              id: Schema.Literal(id),
              metafield: Schema.NullOr(Field),
            }),
          })
        )(data);
        if (order.metafield === null) {
          return Option.none();
        }
        const checkpoint = yield* Schema.decodeEffect(checkpointJson)(
          order.metafield.value
        );
        return Option.some({
          checkpoint,
          revision: order.metafield.compareDigest,
        });
      }).pipe(Effect.mapError((cause) => failure(id, "unavailable", cause))),
    save: (id, checkpoint, expected) =>
      Effect.gen(function* () {
        const value = yield* Schema.encodeEffect(checkpointJson)(checkpoint);
        const data = yield* admin.request(
          `mutation SaveOrderWorkflow($metafields:[MetafieldsSetInput!]!) {
      metafieldsSet(metafields:$metafields) {
        metafields { key type value compareDigest owner { ... on Order { id } } }
        userErrors { code message }
      }
    }`,
          {
            metafields: [
              {
                compareDigest: Option.isSome(expected)
                  ? expected.value.revision
                  : null,
                key,
                namespace,
                ownerId: id,
                type: "json",
                value,
              },
            ],
          }
        );
        const { metafieldsSet } = yield* Schema.decodeUnknownEffect(
          Schema.Struct({
            metafieldsSet: Schema.Struct({
              metafields: Schema.NullOr(
                Schema.Array(
                  Schema.Struct({
                    ...Field.fields,
                    key: Schema.Literal(key),
                    owner: Schema.Struct({ id: Schema.Literal(id) }),
                  })
                )
              ),
              userErrors: Schema.Array(
                Schema.Struct({
                  code: Schema.NullOr(Schema.String),
                  message: Schema.String,
                })
              ),
            }),
          })
        )(data);
        if (
          metafieldsSet.userErrors.some(
            (error) =>
              error.code === "INVALID_COMPARE_DIGEST" ||
              error.code === "STALE_OBJECT"
          )
        ) {
          return yield* failure(id, "conflict");
        }
        if (
          metafieldsSet.userErrors.length ||
          metafieldsSet.metafields?.length !== 1 ||
          metafieldsSet.metafields[0]?.value !== value
        ) {
          return yield* failure(id, "unavailable");
        }
      }).pipe(
        Effect.mapError((cause) =>
          Schema.is(OrderLifecycleFailure)(cause)
            ? cause
            : failure(id, "unavailable", cause)
        )
      ),
  });
export const orderLifecycleRecordsLayer = Layer.unwrap(
  ShopifyCompanyAdmin.pipe(Effect.map(orderLifecycleRecordsLayerWith))
);
