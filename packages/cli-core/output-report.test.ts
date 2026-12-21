import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vitest";

import { renderReport } from "./output-render";
import { runtimeEnvironmentNextTasks } from "./runtime-environment-output";

const manifest = [
  { applications: ["web", "api"], key: "PROVIDER_KEY", sensitive: true },
] as const;

describe("provisioning receipt presentation", () => {
  it("frames a receipt and follow-up work together without corrupting commands or color widths", () => {
    const report = {
      outcome: "action-required",
      sections: [
        {
          facts: [{ label: "Project", value: "example" }],
          title: "Provisioned",
        },
      ],
      summary: "The service is provisioned.",
      tasks: [
        {
          commands: ["pnpm cli verify --project example"],
          detail:
            "Check the configured service using the generated runtime configuration. This paragraph is long enough to wrap across several terminal lines while remaining inside the provider's frame.",
          id: "verify",
          title: "Verify delivery",
          verify: "The check succeeds.",
          where: "Your application",
        },
      ],
      title: "CMS · Example",
    } as const;
    const plain = renderReport(report, { color: false, width: 72 });
    const color = renderReport(report, { color: true, width: 72 });
    for (const fragment of [
      "┌─ CMS · Example",
      "$ pnpm cli verify --project example",
      "Verify: The check succeeds.",
    ]) {
      expect(plain).toContain(fragment);
    }
    expect(stripVTControlCharacters(color)).toBe(plain);
    for (const line of plain
      .split("\n")
      .filter((candidate) => /^[│┌└]/u.test(candidate))) {
      expect(line).toHaveLength(72);
    }
  });

  it("targets only the applications declared by the provider for a local publication", () => {
    const tasks = runtimeEnvironmentNextTasks(
      { destination: "local", mode: 0o600, path: "/private/provider.env" },
      manifest
    );
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.where).toBe("apps/web, apps/api");
    expect(tasks[0]?.detail).toContain("/private/provider.env");
    expect(tasks[0]?.detail).toContain("not automatically loaded");
    expect(tasks[0]?.where).not.toContain("admin");
  });

  it("uses actual Vercel project/environment receipts instead of local-copy instructions", () => {
    const tasks = runtimeEnvironmentNextTasks(
      {
        deploymentRequired: true,
        destination: "vercel",
        environments: ["preview:feature"],
        projects: [
          {
            application: "api",
            organizationId: "org",
            projectId: "api-project",
            variables: ["PROVIDER_KEY"],
          },
        ],
        publicationMode: "create",
      },
      manifest
    );
    expect(tasks[0]?.id).toBe("runtime.redeploy");
    expect(tasks[0]?.where).toContain("api-project");
    expect(tasks[0]?.where).toContain("preview:feature");
    expect(tasks[0]?.where).not.toContain("web");
    expect(tasks[0]?.detail).not.toContain("credential file");
  });
});
