import type { MigrationRunSummary } from "migrate-sdk";

import type { CommandReport } from "./output-model";

export const migrationPlanReport = (
  definitions: readonly string[],
  source: string
): CommandReport => ({
  outcome: "plan",
  sections: [
    {
      facts: [
        { label: "Source", value: source },
        ...definitions.map((value, index) => ({
          label: `Stage ${index + 1}`,
          value,
        })),
      ],
      title: "Inputs and migration order",
    },
  ],
  summary: "Migration plan prepared. No destination reads or writes.",
  tasks: [],
});

export const migrationRunReport = (
  summary: MigrationRunSummary,
  stateDirectory: string
): CommandReport => ({
  outcome: "ready",
  sections: [
    {
      facts: [
        { label: "Run", value: summary.runId },
        { label: "State directory", value: stateDirectory },
      ],
      title: "Migration run",
    },
    {
      facts: summary.definitions.map((definition) => ({
        label: definition.definitionId,
        value: definition.status,
      })),
      title: "Stages",
    },
  ],
  summary: "Provisioning completed successfully.",
  tasks: [],
});
