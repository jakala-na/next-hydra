import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { NodeServices } from "@effect/platform-node";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadCliConfigProvider } from "./config-provider";

const TEST_ENVIRONMENT_KEY = "CLI_CONFIG_PROVIDER_TEST";
const originalValue = process.env[TEST_ENVIRONMENT_KEY];

describe("CLI config provider", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    if (originalValue === undefined) {
      Reflect.deleteProperty(process.env, TEST_ENVIRONMENT_KEY);
    } else {
      process.env[TEST_ENVIRONMENT_KEY] = originalValue;
    }
  });

  it("keeps pooled and migration connections together across aliases", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "config-provider-"));
    const envFile = path.join(directory, "project.env");
    try {
      vi.stubEnv("DATABASE_URI", "postgresql://other/site");
      vi.stubEnv("DATABASE_URL_UNPOOLED", "postgresql://other-direct/site");
      vi.stubEnv(TEST_ENVIRONMENT_KEY, "inherited");
      await writeFile(envFile, "DATABASE_URL=postgresql://pool/site");
      const values = await Effect.runPromise(
        Effect.gen(function* () {
          const source = yield* loadCliConfigProvider(envFile);
          return yield* Effect.forEach(
            [
              "DATABASE_URL",
              "DATABASE_URI",
              "DATABASE_URL_UNPOOLED",
              TEST_ENVIRONMENT_KEY,
            ],
            (key) => source.load([key]).pipe(Effect.map((node) => node?.value))
          );
        }).pipe(Effect.provide(NodeServices.layer))
      );
      expect(values).toEqual([
        "postgresql://pool/site",
        undefined,
        undefined,
        "inherited",
      ]);
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  });

  it("lets an explicit env file override inherited values", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "next-hydra-env-"));
    const envFile = path.join(directory, "project.env");

    try {
      process.env[TEST_ENVIRONMENT_KEY] = "inherited";
      await writeFile(envFile, `${TEST_ENVIRONMENT_KEY}=from-file`, "utf-8");

      const value = await loadCliConfigProvider(envFile).pipe(
        Effect.flatMap((provider) => provider.load([TEST_ENVIRONMENT_KEY])),
        Effect.provide(NodeServices.layer),
        Effect.runPromise
      );

      expect(value?.value).toBe("from-file");
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  });
});
