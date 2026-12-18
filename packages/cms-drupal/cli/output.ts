import type { CommandReport, NextTask } from "@repo/cli-core/output-model";
import { runtimeEnvironmentReceiptDescription } from "@repo/cli-core/runtime-environment";
import type { RuntimeEnvironmentPublicationReceipt } from "@repo/cli-core/runtime-environment";
import { runtimeEnvironmentNextTasks } from "@repo/cli-core/runtime-environment-output";

import { drupalRuntimeEnvironmentManifest } from "./runtime-environment";

export const drupalSteps = {
  destination: {
    group: "CMS",
    interactive: true,
    title: "Check the credential destination",
  },
  graphql: { group: "CMS", title: "Generate GraphQL files from Drupal" },
  install: {
    group: "CMS",
    interactive: true,
    title: "Run the Drupal installer and selected recipes",
  },
  publication: { group: "CMS", title: "Publish runtime credentials" },
} as const;

export function drupalProvisioningReport(
  directory: string,
  baseUrl: string,
  credentials: RuntimeEnvironmentPublicationReceipt
): CommandReport {
  const tasks: NextTask[] = [
    ...runtimeEnvironmentNextTasks(
      credentials,
      drupalRuntimeEnvironmentManifest
    ),
  ];
  if (credentials.destination === "vercel") {
    tasks.push({
      detail:
        "Set DRUPAL_FRONTEND_URL to the deployed storefront origin so previews and revalidation reach it, then run ddev restart and ddev drush cr.",
      id: "cms.drupal.frontend",
      title: "Point Drupal at the deployed storefront",
      verify:
        "Saving content in Drupal revalidates the deployed storefront and preview opens it.",
      where: `${directory} > .ddev/config.local.yaml > web_environment`,
    });
  }
  tasks.push({
    detail:
      "Publish content from the installed model and open its application URL. Use preview to check an unpublished change.",
    id: "cms.drupal.verify",
    title: "Verify CMS delivery and preview",
    verify: "Published content loads and preview shows draft changes.",
    where: "Drupal and your web application",
  });
  return {
    outcome: "action-required",
    sections: [
      {
        facts: [
          { label: "Drupal application", value: directory },
          { label: "Installer", value: "ddev install completed" },
          {
            label: "GraphQL",
            value: "generated from the installed Drupal site",
          },
          { label: "Drupal URL", value: baseUrl },
          {
            label: "Credentials",
            value: runtimeEnvironmentReceiptDescription(credentials),
          },
        ],
        title: "Provisioned",
      },
    ],
    summary:
      "The Drupal installer completed. Connect and verify the application below.",
    tasks,
    title: "CMS · Drupal",
  };
}
