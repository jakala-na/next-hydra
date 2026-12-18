import { NodeServices } from "@effect/platform-node";
import {
  RuntimeEnvironmentPublicationError,
  RuntimeEnvironmentPublisher,
} from "@repo/cli-core/runtime-environment";
import { createCanonicalContentSearchProjection } from "@repo/search/content-search-projection";
import {
  Config,
  ConfigProvider,
  Effect,
  Exit,
  Layer,
  Redacted,
  Stdio,
} from "effect";
import { Command } from "effect/cli";
import {
  errorLines,
  layer as testConsoleLayer,
  logLines,
} from "effect/testing/TestConsole";
import { beforeEach, describe, expect, it } from "vitest";

import type { ContentIndexingHandoffContext } from "./content-indexing-handoff";
import { createSearchCommand } from "./index";
import { AlgoliaAdministration } from "./provisioning/administration";
import { AlgoliaProvisioningConfig } from "./provisioning/config";

const storeConfiguration = [
  { currency: "USD", isDefault: true, locale: "en-US", storeKey: "us" },
];

interface TestState {
  failPublication: boolean;
  writes: number;
  appCalls: number;
  installedKey: string;
  handoffs: ContentIndexingHandoffContext[];
}
const state: TestState = {
  appCalls: 0,
  failPublication: false,
  handoffs: [],
  installedKey: "",
  writes: 0,
};

const provisioningLayer = () =>
  Layer.mergeAll(
    Layer.succeed(AlgoliaProvisioningConfig, {
      adminApiKey: Redacted.make("private-admin-key"),
      applicationId: "app-123",
      region: "us",
    }),
    AlgoliaAdministration.layerFrom({
      configureAlgoliaDestinationAuthentication: () =>
        Effect.die("Unused commerce operation"),
      configureAlgoliaTransformationSecrets: () =>
        Effect.die("Unused commerce operation"),
      configureCommercetoolsAuthentication: () =>
        Effect.die("Unused commerce operation"),
      configureCommercetoolsConnector: () =>
        Effect.die("Unused commerce operation"),
      configureConnectorKey: () => Effect.die("Unused commerce operation"),
      configureContentKey: () =>
        Effect.succeed(Redacted.make("private-content-key")),
      configureIndex: () =>
        Effect.sync(() => {
          state.writes += 1;
        }),
      configureQuerySuggestions: () => Effect.void,
      configureSearchKey: () =>
        Effect.succeed(Redacted.make("private-search-key")),
      findCommercetoolsAuthentication: () =>
        Effect.die("Unused commerce operation"),
    }),
    RuntimeEnvironmentPublisher.layerFrom({
      prepare: ({ destination, manifest }) => {
        if (destination.destination === "local") {
          return Effect.succeed({
            destination: "local" as const,
            manifest,
            path: destination.output,
          });
        }
        return Effect.succeed({
          destination: "vercel" as const,
          environments: destination.environments,
          manifest,
          projects: [],
          publicationMode: destination.publicationMode,
        });
      },
      publish: (prepared) => {
        if (state.failPublication) {
          return Effect.fail(
            new RuntimeEnvironmentPublicationError({
              cause: new Error("unavailable"),
              destination: prepared.destination,
              message: "Could not publish credentials",
            })
          );
        }
        if (prepared.destination === "local") {
          return Effect.succeed({
            destination: "local" as const,
            mode: 0o600,
            path: prepared.path,
          });
        }
        return Effect.succeed({
          deploymentRequired: true as const,
          destination: "vercel" as const,
          environments: prepared.environments,
          projects: [],
          publicationMode: prepared.publicationMode,
        });
      },
    })
  );

function command(hasCommerce = false) {
  return createSearchCommand(
    Effect.succeed(ConfigProvider.fromUnknown({})),
    {
      content: {
        createIndexingHandoff: (_indexName, context) => {
          state.handoffs.push(context);
          return {
            tasks: [
              ...(context.appInstalled
                ? []
                : [
                    {
                      detail: `Read credentials from ${context.credentialsLocation}.`,
                      id: "cms.configure",
                      title: "Configure the CMS app",
                      where: "CMS > app",
                    },
                  ]),
              {
                detail: "Start the initial sync.",
                id: "cms.sync",
                title: "Run the initial content sync",
                where: "CMS > app",
              },
            ],
            title: "CMS indexing",
          };
        },
        createProjection: (indexName) =>
          Effect.succeed(createCanonicalContentSearchProjection(indexName)),
        indexingOperations: ["search", "upsert", "delete"],
        installContentSearchApp: (options, provider) =>
          Effect.gen(function* () {
            state.appCalls += 1;
            const key = yield* Config.Redacted(
              "ALGOLIA_CONTENT_WRITE_API_KEY"
            ).pipe(Effect.provide(ConfigProvider.layer(provider)));
            state.installedKey = Redacted.value(key);
            return {
              configuredMappings: [
                { contentTypeUid: "page", fields: ["title"] },
              ],
              environment: "production",
              indexName: options.indexName,
              installationUid: "app-456",
              status: "installed" as const,
            };
          }),
      },
      products: hasCommerce
        ? {
            generateTypes: () => Effect.void,
            prepare: () =>
              Effect.succeed({
                priceCustomerGroupIds: [],
                provision: () => Effect.succeed({ connectors: 1 }),
                storefronts: storeConfiguration,
              }),
            storefronts: storeConfiguration,
          }
        : undefined,
    },
    provisioningLayer
  );
}

async function run(args: string[], hasCommerce = false) {
  return await Effect.gen(function* () {
    const exit = yield* Command.runWith(command(hasCommerce), {
      renderErrors: false,
      version: "test",
    })([
      "provision",
      "--locale",
      "en-US",
      "--index-prefix",
      "demo",
      "--output",
      "search.env",
      "--yes",
      ...args,
    ]).pipe(Effect.exit);
    return {
      exit,
      stderr: (yield* errorLines).join("\n"),
      stdout: (yield* logLines).join("\n"),
    };
  }).pipe(
    Effect.provide(
      Layer.mergeAll(NodeServices.layer, Stdio.layerTest({}), testConsoleLayer)
    ),
    Effect.runPromise
  );
}

describe("composed search provision output", () => {
  beforeEach(() => {
    state.failPublication = false;
    state.writes = 0;
    state.appCalls = 0;
    state.installedKey = "";
    state.handoffs.length = 0;
  });

  it("prints one combined receipt and contextual provider tasks for manual CMS setup", async () => {
    const output = await run([], true);
    expect(Exit.isSuccess(output.exit)).toBeTruthy();
    expect(output.stdout.match(/Your next steps/gu)).toHaveLength(1);
    for (const fragment of [
      "Configure the CMS app",
      "Apply the runtime configuration",
      "apps/web",
    ]) {
      expect(output.stdout).toContain(fragment);
    }
    expect(output.stdout.replaceAll(/\s+/gu, " ")).toContain(
      "Load the required runtime variables from search.env"
    );
    for (const fragment of [
      "Initial reindexes completed: 1",
      "Verify product and content search together",
    ]) {
      expect(output.stdout).toContain(fragment);
    }
    expect(state.handoffs).toEqual([
      { appInstalled: false, credentialsLocation: "search.env" },
    ]);
  });

  it("removes completed app setup while retaining sync and keeping generated keys private", async () => {
    const output = await run(["--install-content-search-app"]);
    expect(Exit.isSuccess(output.exit)).toBeTruthy();
    expect({
      calls: state.appCalls,
      key: state.installedKey,
      mappings: state.handoffs[0]?.configuredMappings,
    }).toEqual({
      calls: 1,
      key: "private-content-key",
      mappings: [{ contentTypeUid: "page", fields: ["title"] }],
    });
    expect(output.stdout).not.toContain("Configure the CMS app");
    for (const fragment of [
      "Apply the runtime configuration",
      "apps/web",
      "restart or redeploy them",
      "Run the initial content sync",
      "installed (app-456)",
      "Content mappings applied: page",
    ]) {
      expect(output.stdout.replaceAll(/\s+/gu, " ")).toContain(fragment);
    }
    for (const secret of [
      "private-content-key",
      "private-admin-key",
      "private-search-key",
    ]) {
      expect(output.stdout + output.stderr).not.toContain(secret);
    }
  });

  it("renders a structured dry run without provisioning or installing the CMS app", async () => {
    const output = await run(["--dry-run", "--install-content-search-app"]);
    expect(Exit.isSuccess(output.exit)).toBeTruthy();
    for (const fragment of ["DRY RUN", "demo--content"]) {
      expect(output.stdout).toContain(fragment);
    }
    expect(output.stdout).not.toContain("ACTION REQUIRED");
    expect(state.writes).toBe(0);
    expect(state.appCalls).toBe(0);
  });

  it("reports publication failure without a completion receipt or CMS installation", async () => {
    state.failPublication = true;
    const output = await run(["--install-content-search-app"]);
    expect({
      appCalls: state.appCalls,
      failed: Exit.isFailure(output.exit),
      wrote: state.writes > 0,
    }).toEqual({ appCalls: 0, failed: true, wrote: true });
    expect(output.stderr).toContain(
      "FAIL  Search · Publish search and content credentials"
    );
    expect(output.stderr).toContain("STOPPED  Set up search");
    expect(output.stdout).toBe("");
  });
});
