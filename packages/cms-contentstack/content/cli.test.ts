import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { NodeServices } from "@effect/platform-node";
import { ContentEntry } from "@repo/cms-core";
import { Cause, Effect, Exit, Schema } from "effect";
import { Command } from "effect/cli";
import { describe, expect, it } from "vitest";

import { createCmsCommand } from "../cli/index";

const run = async (args: string[]) =>
  await Command.runWith(createCmsCommand(Effect.die("No credentials needed")), {
    version: "test",
  })(["data", ...args]).pipe(
    Effect.provide(NodeServices.layer),
    Effect.exit,
    Effect.runPromise
  );

describe("Contentstack content CLI", () => {
  it("initializes, validates, plans offline and rejects broken sources", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "cms-contentstack-cli-"));
    try {
      expect(
        Exit.isSuccess(await run(["init", "--directory", directory]))
      ).toBeTruthy();
      expect(
        Exit.isSuccess(await run(["validate", "--directory", directory]))
      ).toBeTruthy();
      expect(
        Exit.isSuccess(await run(["setup", "--directory", directory, "--plan"]))
      ).toBeTruthy();
      const unaddressed = await run(["setup", "--directory", directory]);
      const failure = Exit.isFailure(unaddressed)
        ? Cause.squash(unaddressed.cause)
        : undefined;
      expect(failure instanceof Error ? failure.message : "").toContain(
        "--management-token-alias"
      );
      const file = path.join(directory, "entries.json");
      const entries = Schema.decodeUnknownSync(
        Schema.fromJsonString(Schema.Array(ContentEntry))
      )(readFileSync(file, "utf-8"));
      // The default navigation links to this entry.
      writeFileSync(
        file,
        JSON.stringify(entries.filter(({ key }) => key !== "maintenance-guide"))
      );
      expect(
        Exit.isFailure(await run(["setup", "--directory", directory, "--plan"]))
      ).toBeTruthy();
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });
});
