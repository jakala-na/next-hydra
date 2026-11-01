import { createApiBuilderFromCtpClient } from "@commercetools/platform-sdk";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { migration } from "../migrations/scripts/2026-11-01-120000-add-order-workflow-field";

const Update = Schema.Struct({
  actions: Schema.Array(
    Schema.Struct({
      action: Schema.Literal("addFieldDefinition"),
      fieldDefinition: Schema.Struct({
        name: Schema.String,
        inputHint: Schema.String,
        required: Schema.Boolean,
        type: Schema.Struct({ name: Schema.String }),
        label: Schema.Record(Schema.String, Schema.String),
      }),
    })
  ),
  version: Schema.Int,
});
describe("Order workflow Custom Field provisioning", () => {
  it("adds the optional JSON String field once and preserves existing checkout definitions", async () => {
    let version = 1;
    const fieldDefinitions = [
      { name: "checkoutContact" },
      { name: "checkoutDeliveryDetails" },
    ];
    const writes: (typeof Update.Type)[] = [];
    const api = createApiBuilderFromCtpClient({
      execute: async (request: {
        readonly method: string;
        readonly body?: unknown;
      }) => {
        if (request.method === "POST") {
          const update = Schema.decodeUnknownSync(Update)(request.body);
          writes.push(update);
          fieldDefinitions.push(
            ...update.actions.map((action) => ({
              name: action.fieldDefinition.name,
            }))
          );
          version += 1;
        }
        return await Promise.resolve({
          body: {
            fieldDefinitions,
            id: "order-type",
            key: "orderCustomFields",
            version,
          },
          statusCode: 200,
        });
      },
    }).withProjectKey({ projectKey: "project" });
    await migration.up(api);
    await migration.up(api);
    expect(writes).toEqual([
      {
        actions: [
          {
            action: "addFieldDefinition",
            fieldDefinition: {
              inputHint: "MultiLine",
              label: { "en-US": "Order workflow" },
              name: "orderWorkflow",
              required: false,
              type: { name: "String" },
            },
          },
        ],
        version: 1,
      },
    ]);
    expect(fieldDefinitions.map((field) => field.name)).toEqual([
      "checkoutContact",
      "checkoutDeliveryDetails",
      "orderWorkflow",
    ]);
  });
});
