import type { CommandReport, NextTask } from "@repo/cli-core/output-model";
import { runtimeEnvironmentReceiptDescription } from "@repo/cli-core/runtime-environment";
import { runtimeEnvironmentNextTasks } from "@repo/cli-core/runtime-environment-output";

import { commerceRuntimeEnvironmentManifest } from "./credential-handoff";
import type { ProvisioningReceipt } from "./model";

export const commerceSteps = {
  client: { group: "Commerce", title: "Create the runtime API Client" },
  destination: {
    group: "Commerce",
    interactive: true,
    title: "Check the credential destination",
  },
  migrations: {
    group: "Commerce",
    interactive: true,
    title: "Apply starter migrations",
  },
  project: { group: "Commerce", title: "Prepare the commerce project" },
  publication: { group: "Commerce", title: "Publish runtime credentials" },
  revocation: { group: "Commerce", title: "Revoke the bootstrap API Client" },
} as const;

export function commerceProvisioningReport(
  receipt: ProvisioningReceipt
): CommandReport {
  let bootstrapClient = "revocation required";
  if (receipt.bootstrapClientRevoked) {
    bootstrapClient = "revoked";
  } else if (receipt.bootstrapClientRetained) {
    bootstrapClient = "retained for provisioning";
  }
  const tasks: NextTask[] = [
    ...runtimeEnvironmentNextTasks(
      receipt.credentials,
      commerceRuntimeEnvironmentManifest
    ),
  ];
  if (!receipt.bootstrapClientRevoked && !receipt.bootstrapClientRetained) {
    tasks.push({
      detail:
        "Confirm the applications use the generated runtime client, then revoke the bootstrap client used for provisioning.",
      id: "commerce.revoke-bootstrap",
      title: "Revoke the bootstrap API Client",
      verify:
        "The bootstrap client is revoked and the runtime client remains active.",
      where: `commercetools > ${receipt.project.projectKey} > API Clients`,
    });
  }
  tasks.push({
    detail: `Make a catalog request against project ${receipt.project.projectKey}. If the project has published products, open one in the storefront.`,
    id: "commerce.verify",
    title: "Verify Commerce access",
    verify:
      "The storefront and API use the generated runtime client without authentication errors.",
    where: "Your storefront and API",
  });
  return {
    outcome: "action-required",
    sections: [
      {
        facts: [
          { label: "Project", value: receipt.project.projectKey },
          { label: "Runtime API Client", value: receipt.runtimeClientId },
          {
            label: "Product Search",
            value: receipt.project.searchIndexingStatus,
          },
          {
            label: "Migrations applied",
            value: String(receipt.seed.migrationsApplied),
          },
          {
            label: "Credentials",
            value: runtimeEnvironmentReceiptDescription(receipt.credentials),
          },
          {
            label: "Bootstrap API Client",
            value: bootstrapClient,
          },
        ],
        title: "Provisioned",
      },
    ],
    summary:
      "The project is provisioned. Complete the application setup below.",
    tasks,
    title: "Commerce · commercetools",
  };
}
