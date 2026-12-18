import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Schema } from "effect";
import { Command } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestConsole } from "effect/testing";

import { command } from "../src/commands.ts";
import { Workspaces } from "../src/workspaces.ts";
import { liveWorkspace } from "./fixtures/live-workspace.ts";
import {
  installedApplication,
  packageManager,
} from "./fixtures/package-manager.ts";
import { fixture } from "./fixtures/workspace.ts";

const platform = Layer.effect(
  ChildProcessSpawner.ChildProcessSpawner,
  Effect.gen(function* () {
    const live = yield* ChildProcessSpawner.ChildProcessSpawner;
    const installer = yield* packageManager(installedApplication);
    return ChildProcessSpawner.make((process) =>
      process._tag === "StandardCommand" && process.command === "pnpm"
        ? installer.spawn(process)
        : live.spawn(process)
    );
  })
).pipe(Layer.provideMerge(NodeServices.layer));

it.live(
  "creates and installs from the caller's relative repository with explicit add-ons and Git opt-out",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const processes = yield* ChildProcessSpawner.ChildProcessSpawner;
      const { source, destination } = yield* fixture("application");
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
          "Authored source",
        ],
      ]) {
        if (
          (yield* processes.exitCode(
            ChildProcess.make("git", args, { cwd: source })
          )) !== 0
        ) {
          return yield* Effect.die("Cannot commit authored source");
        }
      }
      yield* Command.runWith(command(source, "0.3.0"), { version: "0.3.0" })([
        destination,
        "--yes",
        "--repo-url",
        ".",
        "--without",
        "cms",
        "--without",
        "auth",
        "--without",
        "commerce",
        "--without",
        "search",
        "--add-on",
        "branding",
        "--add-on",
        "instrumentation",
        "--skip-git",
      ]);
      expect(
        yield* Effect.filter(
          [
            "apps/web/public/brand.svg",
            "apps/web/node_modules/next/package.json",
            ".git",
          ],
          (file) => fs.exists(`${destination}/${file}`)
        )
      ).toStrictEqual([
        "apps/web/public/brand.svg",
        "apps/web/node_modules/next/package.json",
      ]);
      const setup: unknown = JSON.parse(
        yield* fs.readFileString(`${destination}/setup-steps.json`)
      );
      expect(setup).toMatchObject({
        format: "workspace-setup",
        version: 1,
        cliVersion: "0.3.0",
        dependencies: "current",
      });
      expect(setup).toHaveProperty("groups[0]");
      const output = (yield* TestConsole.logLines).join("\n");
      const missing = [
        "┌─ branding",
        "Upload the brand assets before publishing.",
        "┌─ app-web",
        "Configure the site URL before starting the application.",
        "Dependencies installed.",
        "Follow the setup steps above before starting the app.",
        "pnpm dlx create-next-hydra@0.3.0 setup .",
      ].filter((fragment) => !output.includes(fragment));
      expect(missing).toStrictEqual([]);
      expect(output).not.toContain(
        "Configure the privacy policy before publishing."
      );
    }).pipe(
      Effect.provide([
        liveWorkspace.pipe(Layer.provideMerge(platform)),
        TestConsole.layer,
      ])
    )
);

it.live(
  "creates from a committed repository revision without consuming or changing its dirty working tree",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const processes = yield* ChildProcessSpawner.ChildProcessSpawner;
      const { source, destination } = yield* fixture();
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
          "Authored source",
        ],
      ]) {
        if (
          (yield* processes.exitCode(
            ChildProcess.make("git", args, { cwd: source })
          )) !== 0
        ) {
          return yield* Effect.die("Cannot commit authored source");
        }
      }
      yield* fs.writeFileString(
        `${source}/article.ts`,
        'export const article = "Uncommitted";\n'
      );
      const workspace = yield* (yield* Workspaces).fresh({
        destination,
        name: "revision-site",
        selection: { addOns: [], providers: { cms: "example/cms/editorial" } },
        source: { kind: "repository", ref: "HEAD", repository: source },
      });
      yield* workspace.materialize({ install: "skip" });
      expect(
        yield* fs.readFileString(`${destination}/apps/web/article.ts`)
      ).toBe('export const article = "Article";\n');
      expect(yield* fs.readFileString(`${source}/article.ts`)).toBe(
        'export const article = "Uncommitted";\n'
      );
      expect(
        yield* fs.exists(`${destination}/.workspace-composition.json`)
      ).toBeFalsy();
    }).pipe(
      Effect.provide(liveWorkspace.pipe(Layer.provideMerge(NodeServices.layer)))
    )
);

it.live("initializes application Git without committing when requested", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const processes = yield* ChildProcessSpawner.ChildProcessSpawner;
    const { source, destination } = yield* fixture();
    const workspace = yield* (yield* Workspaces).fresh({
      destination,
      name: "git-site",
      selection: { addOns: [], providers: {} },
      source: { kind: "working-tree", root: source },
    });
    yield* workspace.materialize({ git: "initialize", install: "skip" });
    expect(yield* fs.exists(`${destination}/.git`)).toBeTruthy();
    expect(
      yield* processes.exitCode(
        ChildProcess.make("git", ["rev-parse", "--verify", "HEAD"], {
          cwd: destination,
          stderr: "ignore",
          stdout: "ignore",
        })
      )
    ).not.toBe(0);
    expect(
      yield* fs.exists(`${destination}/.workspace-composition.json`)
    ).toBeFalsy();
  }).pipe(
    Effect.provide(liveWorkspace.pipe(Layer.provideMerge(NodeServices.layer)))
  )
);

for (const scenario of [
  {
    name: "explicit registry-owned recipe flags",
    flags: ["--recipe", "experience=consumer"],
    fails: false,
  },
  {
    name: "an explicitly requested legacy assembly",
    flags: ["--add-on", "legacy-consumer"],
    fails: false,
  },
  { name: "missing required recipe choices", flags: [], fails: true },
  {
    name: "a legacy alias with an invalid explicit choice",
    flags: ["--add-on", "legacy-consumer", "--recipe", "experience=missing"],
    fails: true,
  },
]) {
  it.live(`handles ${scenario.name} before publication`, () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const processes = yield* ChildProcessSpawner.ChildProcessSpawner;
      const { source, destination } = yield* fixture("application");
      const { applyEdits, modify } = yield* Effect.promise(
        async () => await import("jsonc-parser")
      );
      const catalog = yield* fs.readFileString(`${source}/registry.json`);
      const parsed = yield* Schema.decodeEffect(
        Schema.fromJsonString(
          Schema.Struct({
            items: Schema.Array(Schema.Struct({ name: Schema.String })),
          })
        )
      )(catalog);
      const appIndex = parsed.items.findIndex(
        (item) => item.name === "app-web"
      );
      const withGroup = applyEdits(
        catalog,
        modify(
          catalog,
          ["items", appIndex, "meta", "nextHydra", "recipeGroups"],
          [
            {
              choices: [
                {
                  value: "consumer",
                  title: "Consumer",
                  recipe: "consumer-choice",
                },
              ],
              id: "experience",
              max: 1,
              min: 1,
              order: 1,
              title: "Choose an experience",
            },
          ],
          {}
        )
      );
      const updated = applyEdits(
        withGroup,
        modify(
          withGroup,
          ["items", -1],
          {
            files: [
              {
                path: "experience.ts",
                target: "~/apps/web/experience.ts",
                type: "registry:file",
              },
            ],
            meta: { nextHydra: { id: "example/consumer", kind: "recipe" } },
            name: "consumer-choice",
            type: "registry:item",
          },
          {}
        )
      );
      yield* fs.writeFileString(
        `${source}/registry.json`,
        applyEdits(
          updated,
          modify(
            updated,
            ["items", -1],
            {
              name: "legacy-consumer",
              type: "registry:item",
              registryDependencies: ["consumer-choice"],
              meta: {
                nextHydra: {
                  id: "example/legacy-consumer",
                  kind: "add-on",
                  legacyRecipeSelection: true,
                  deprecated: "Use the experience recipe group.",
                },
              },
            },
            {}
          )
        )
      );
      yield* fs.writeFileString(
        `${source}/experience.ts`,
        'export const experience = "consumer";\n'
      );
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
          "Authored recipes",
        ],
      ]) {
        const code = yield* processes.exitCode(
          ChildProcess.make("git", args, { cwd: source })
        );
        if (code !== 0) {
          return yield* Effect.die("Cannot commit authored source");
        }
      }
      const run = Command.runWith(command(source), { version: "0.3.0" })([
        destination,
        "--yes",
        "--skip-git",
        "--repo-url",
        ".",
        "--without",
        "cms",
        "--without",
        "auth",
        "--without",
        "commerce",
        "--without",
        "search",
        ...scenario.flags,
      ]);
      if (scenario.fails) {
        const error = yield* run.pipe(Effect.flip);
        expect(error._tag).toBe("InvalidComposition");
        expect(yield* fs.exists(destination)).toBeFalsy();
        return;
      }
      yield* run;
      expect(
        yield* fs.readFileString(`${destination}/apps/web/experience.ts`)
      ).toBe('export const experience = "consumer";\n');
    }).pipe(
      Effect.provide([
        liveWorkspace.pipe(Layer.provideMerge(platform)),
        TestConsole.layer,
      ])
    )
  );
}
