import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { NodeServices } from "@effect/platform-node";
import { loadContentProfile } from "@repo/cms-core/profile";
import { Effect, Redacted } from "effect";
import { Command } from "effect/cli";
import { describe, it, expect, vi } from "vitest";

import { contentfulModel, starterContent } from "./content-model";
import type { GenerateGraphql } from "./generate";
import { createCmsCommand } from "./index";
import { runWith } from "./test-environment";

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
    const run = async (action: string, ...flags: string[]) => {
      await Effect.runPromise(
        command(["data", action, "--directory", directory, ...flags]).pipe(
          Effect.provide(NodeServices.layer)
        )
      );
    };
    try {
      await run("init");
      const model = contentfulModel();
      expect(loadContentProfile(directory, model)).toEqual(
        starterContent(model)
      );
      await run("validate");
      await expect(run("setup", "--plan")).resolves.toBeUndefined();
      await expect(
        run("setup", "--plan", "--draft-only")
      ).resolves.toBeUndefined();
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });
});
