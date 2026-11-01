import { migrationClient } from "../migration-client";
import type { MigrationDefinition } from "../types";

export const migration: MigrationDefinition = {
  description:
    "Persist workflow execution and notification checkpoints on the Order",
  name: "Add Order Workflow Field",
  async up(apiRoot) {
    const builder = await migrationClient(apiRoot)
      .ensureType("orderCustomFields", {
        description: {
          "en-US": "Custom fields persisted on a Cart and copied to its Order",
        },
        name: { "en-US": "Order Custom Fields" },
        resourceTypeIds: ["order"],
      })
      .init();
    if (!builder.fieldExists("orderWorkflow")) {
      builder.addStringField(
        "orderWorkflow",
        { "en-US": "Order workflow" },
        { inputHint: "MultiLine" }
      );
    }
    await builder.execute();
  },
};
