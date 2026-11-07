import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { NodeServices } from "@effect/platform-node";
import { Effect, Exit } from "effect";
import { Command } from "effect/cli";
import { describe, expect, it } from "vitest";

import { createCmsCommand } from "../cli/index";

describe("Contentstack content CLI", () => {
  it("initializes, validates, plans offline and rejects broken sources", async () => {
    const directory = mkdtempSync(join(tmpdir(), "cms-contentstack-cli-"));
    const run = (args: string[]) =>
      Command.runWith(createCmsCommand(Effect.die("No credentials needed")), {
        version: "test",
      })(["data", ...args]).pipe(
        Effect.provide(NodeServices.layer),
        Effect.exit,
        Effect.runPromise
      );
    try {
      expect(
        Exit.isSuccess(await run(["init", "--directory", directory]))
      ).toBe(true);
      expect(
        Exit.isSuccess(await run(["validate", "--directory", directory]))
      ).toBe(true);
      expect(
        Exit.isSuccess(await run(["setup", "--directory", directory, "--plan"]))
      ).toBe(true);
      const navigation = JSON.parse(
        readFileSync(join(directory, "navigation.json"), "utf8")
      );
      navigation[0].items[0].link.entryKey = "absent";
      writeFileSync(
        join(directory, "navigation.json"),
        JSON.stringify(navigation)
      );
      expect(
        Exit.isFailure(await run(["setup", "--directory", directory, "--plan"]))
      ).toBe(true);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
