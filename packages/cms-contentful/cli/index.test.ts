import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { NodeServices } from "@effect/platform-node";
import { loadContentProfile } from "@repo/cms-core/profile";
import { Effect, Redacted } from "effect";
import { Command } from "effect/cli";
import { describe, it, expect, vi } from "vitest";

import { contentfulModel } from "./content-model";
import type { GenerateGraphql } from "./generate";
import { createCmsCommand } from "./index";
import { runWith, starterContent } from "./test-environment";

describe("Contentful editorial commands", () => {
  it("generates types with only delivery credentials for the selected environment", async () => {
    const generate = vi.fn<GenerateGraphql>().mockResolvedValue(undefined);
    const run = runWith(
      {
        CONTENTFUL_DELIVERY_TOKEN: "delivery",
        CONTENTFUL_ENVIRONMENT: "staging",
        CONTENTFUL_SPACE_ID: "demo",
      },
      generate
    );
    await run("generate");
    expect(generate).toHaveBeenCalledWith(
      "demo",
      "staging",
      Redacted.make("delivery")
    );
  });

  it("keeps delivery credentials out of generation errors", async () => {
    const generate = vi
      .fn<GenerateGraphql>()
      .mockRejectedValue(new Error("Bearer private-token"));
    const run = runWith(
      {
        CONTENTFUL_DELIVERY_TOKEN: "private-token",
        CONTENTFUL_SPACE_ID: "demo",
      },
      generate
    );
    const result = run("generate");
    await expect(result).rejects.toThrow(
      "Contentful GraphQL generation failed"
    );
    await expect(result).rejects.not.toThrow("private-token");
  });

  it("exports the installed provisioning recipe and plans it without credentials", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "cms-contentful-"));
    const command = Command.runWith(
      createCmsCommand(Effect.die("Unexpected credential lookup")),
      { version: "test" }
    );
    const run = async (...args: string[]) => {
      await Effect.runPromise(
        command(["data", ...args]).pipe(Effect.provide(NodeServices.layer))
      );
    };
    try {
      await run("setup", "--plan");
      await run("init", "--directory", directory);
      const model = contentfulModel();
      expect(loadContentProfile(directory, model)).toEqual(
        starterContent(model)
      );
      await run("validate", "--directory", directory);
      await expect(
        run("setup", "--directory", directory, "--plan")
      ).resolves.toBeUndefined();
      await expect(
        run("setup", "--directory", directory, "--plan", "--draft-only")
      ).resolves.toBeUndefined();
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });
});
