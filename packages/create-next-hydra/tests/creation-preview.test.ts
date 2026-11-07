import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Layer } from "effect";
import { Command } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestConsole } from "effect/testing";

import { command } from "../src/commands.ts";
import { liveWorkspace } from "./fixtures/live-workspace.ts";
import { fixture } from "./fixtures/workspace.ts";

const platform = liveWorkspace.pipe(Layer.provideMerge(NodeServices.layer));
const commit = (source: string) =>
  Effect.gen(function* () {
    const processes = yield* ChildProcessSpawner.ChildProcessSpawner;
    for (const args of [
      ["add", "."],
      [
        "-c",
        "user.name=Example",
        "-c",
        "user.email=example@localhost",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.hooksPath=/dev/null",
        "commit",
        "-qm",
        "Preview source",
      ],
    ]) {
      if (
        (yield* processes.exitCode(
          ChildProcess.make("git", args, { cwd: source })
        )) !== 0
      )
        return yield* Effect.die("Cannot commit preview source");
    }
  });

it.live(
  "previews setup before creation and agrees with the saved materialized guide",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { source, destination } = yield* fixture("application");
      yield* commit(source);
      const args = [
        destination,
        "--yes",
        "--repo-url",
        source,
        "--preset",
        "example/preset/site",
        "--no-install",
        "--skip-git",
      ];
      yield* Command.runWith(command(source, "1.2.3"), { version: "1.2.3" })([
        ...args,
        "--dry-run",
        "--json",
      ]);
      const output = (yield* TestConsole.logLines).map(String);
      expect(output).toHaveLength(1);
      const preview = JSON.parse(output[0]!);
      expect(preview).toMatchObject({
        format: "workspace-creation-preview",
        version: 1,
        destination,
        cliVersion: "1.2.3",
        source: { kind: "repository" },
        actions: { install: false, git: "skip" },
      });
      expect(preview.groups.length).toBeGreaterThan(0);
      expect(preview.items).toContain("app-web");
      expect(yield* fs.exists(destination)).toBe(false);
      yield* Command.runWith(command(source, "1.2.3"), { version: "1.2.3" })(
        args
      );
      const saved = JSON.parse(
        yield* fs.readFileString(`${destination}/setup-steps.json`)
      );
      expect(preview.groups).toEqual(saved.groups);
      expect(preview.selection).toEqual(saved.selection);
      expect(preview.source).toEqual(saved.source);
    }).pipe(Effect.provide([platform, TestConsole.layer]))
);

it.live(
  "prints a JSON catalog by default, with optional detail and a human summary",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { source, destination } = yield* fixture("application");
      yield* commit(source);
      for (const flags of [[], ["--details"], ["--no-json"]]) {
        yield* Command.runWith(command(source), { version: "1.2.3" })([
          "catalog",
          "--repo-url",
          source,
          ...flags,
        ]);
      }
      const output = (yield* TestConsole.logLines).map(String);
      expect(output).toHaveLength(3);
      const basic = JSON.parse(output[0]!);
      const detailed = JSON.parse(output[1]!);
      expect(basic).toMatchObject({ format: "workspace-catalog", version: 1 });
      expect(
        basic.catalog.presets.map((preset: { id: string }) => preset.id)
      ).toContain("example/preset/site");
      expect(basic.catalog.nodes).toBeUndefined();
      expect(detailed.catalog.nodes.length).toBeGreaterThan(0);
      expect(Array.isArray(detailed.catalog.edges)).toBe(true);
      expect(output[2]).toContain("Workspace catalog");
      expect(yield* fs.exists(destination)).toBe(false);
    }).pipe(Effect.provide([platform, TestConsole.layer]))
);
