import { renderReport } from "@repo/cli-core/command-output";
import { describe, expect, it } from "vitest";

import {
  ApiClientId,
  PreparedProject,
  ProjectKey,
  ProjectSeedReceipt,
  ProvisioningReceipt,
} from "./model";
import { commerceProvisioningReport } from "./output";
import { commerceRuntimeApplications } from "./runtime-applications";

const receiptData = {
  bootstrapClientRevoked: true,
  credentials: {
    destination: "local",
    mode: 0o600,
    path: "/private/commerce.env",
  },
  project: new PreparedProject({
    projectKey: ProjectKey.make("catalog-project"),
    searchIndexingStatus: "Activated",
  }),
  runtimeClientId: ApiClientId.make("runtime-123"),
  scope: "view_products:catalog-project",
  seed: new ProjectSeedReceipt({ migrationsApplied: 2 }),
} as const;
const receipt = new ProvisioningReceipt(receiptData);

describe(commerceProvisioningReport, () => {
  it("reports committed results without repeating migrations or revocation as remaining tasks", () => {
    const report = commerceProvisioningReport(receipt);
    const text = renderReport(report, { color: false, width: 88 });
    for (const fragment of [
      "┌─ Commerce · commercetools",
      "Project: catalog-project",
      "Product Search: Activated",
      "Migrations applied: 2",
      "Bootstrap API Client: revoked",
    ]) {
      expect(text).toContain(fragment);
    }
    expect(report.tasks.map((task) => task.id)).toEqual([
      "runtime.apply-local",
      "commerce.verify",
    ]);
    expect(report.tasks[0]?.where).toBe(
      commerceRuntimeApplications.map((name) => `apps/${name}`).join(", ")
    );
  });

  it("uses the receipt's revocation state and actual Vercel publication targets", () => {
    const report = commerceProvisioningReport(
      new ProvisioningReceipt({
        ...receiptData,
        bootstrapClientRevoked: false,
        credentials: {
          deploymentRequired: true,
          destination: "vercel",
          environments: ["preview"],
          projects: [
            {
              application: "api",
              organizationId: "org",
              projectId: "api-project",
              variables: ["COMMERCETOOLS_CLIENT_SECRET"],
            },
          ],
          publicationMode: "create",
        },
      })
    );
    expect(report.tasks.map((task) => task.id)).toEqual([
      "runtime.redeploy",
      "commerce.revoke-bootstrap",
      "commerce.verify",
    ]);
    expect(report.tasks[0]?.where).toContain("api-project");
    const text = renderReport(report, { color: false, width: 88 });
    expect(text).toContain("Bootstrap API Client: revocation required");
    expect(text).not.toContain("Bootstrap API Client: revoked");
  });
});
