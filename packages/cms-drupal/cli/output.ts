import type { CommandReport, NextTask } from "@repo/cli-core/output-model";
import { runtimeEnvironmentReceiptDescription } from "@repo/cli-core/runtime-environment";
import type { RuntimeEnvironmentPublicationReceipt } from "@repo/cli-core/runtime-environment";
import { runtimeEnvironmentNextTasks } from "@repo/cli-core/runtime-environment-output";

import { drupalRuntimeEnvironmentManifest } from "./runtime-environment";

export const drupalSteps = {
  destination: {
    group: "CMS",
    title: "Check the credential destination",
    interactive: true,
  },
  install: {
    group: "CMS",
    title: "Run the Drupal installer and selected recipes",
    interactive: true,
  },
  graphql: { group: "CMS", title: "Generate GraphQL files from Drupal" },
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
      id: "cms.drupal.frontend",
      title: "Point Drupal at the deployed storefront",
      where: `${directory} > .ddev/config.local.yaml > web_environment`,
      detail:
        "Set DRUPAL_FRONTEND_URL to the deployed storefront origin so previews and revalidation reach it, then run ddev restart and ddev drush cr.",
      verify:
        "Saving content in Drupal revalidates the deployed storefront and preview opens it.",
    });
  }
  tasks.push({
    id: "cms.drupal.verify",
    title: "Verify CMS delivery and preview",
    where: "Drupal and your web application",
    detail:
      "Publish content from the installed model and open its application URL. Use preview to check an unpublished change.",
    verify: "Published content loads and preview shows draft changes.",
  });
  return {
    title: "CMS · Drupal",
    outcome: "action-required",
    summary:
      "The Drupal installer completed. Connect and verify the application below.",
    sections: [
      {
        title: "Provisioned",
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
      },
    ],
    tasks,
  };
}
