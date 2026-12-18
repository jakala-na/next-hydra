// oxlint-disable-next-line effecttsgo/node-builtin-import -- Exercise the live HTTP registry transport with a local server.
import { once } from "node:events";
import { createServer } from "node:http";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Schema } from "effect";
import { Command } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestConsole } from "effect/testing";

import { command } from "../src/commands.ts";
import { liveWorkspace } from "./fixtures/live-workspace.ts";
import { fixture } from "./fixtures/workspace.ts";

const guideFields = {
  groups: Schema.NonEmptyArray(Schema.Unknown),
  selection: Schema.Unknown,
  source: Schema.Unknown,
};
const SavedGuide = Schema.fromJsonString(Schema.Struct(guideFields));
const CreationPreview = Schema.fromJsonString(
  Schema.Struct({
    ...guideFields,
    actions: Schema.Unknown,
    cliVersion: Schema.String,
    destination: Schema.String,
    format: Schema.Literal("workspace-creation-preview"),
    items: Schema.Array(Schema.String),
    version: Schema.Literal(1),
  })
);
const CatalogReport = Schema.fromJsonString(
  Schema.Struct({
    catalog: Schema.Struct({
      edges: Schema.optional(Schema.Array(Schema.Unknown)),
      nodes: Schema.optional(Schema.NonEmptyArray(Schema.Unknown)),
      addOns: Schema.Array(Schema.Struct({ id: Schema.String })),
    }),
    format: Schema.Literal("workspace-catalog"),
    version: Schema.Literal(1),
  })
);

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
      ) {
        return yield* Effect.die("Cannot commit preview source");
      }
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
      const preview = yield* Schema.decodeUnknownEffect(CreationPreview)(
        output[0]
      );
      expect(preview).toMatchObject({
        destination,
        cliVersion: "1.2.3",
        source: { kind: "repository" },
        actions: { install: false, git: "skip" },
      });
      expect(preview.items).toContain("app-web");
      expect(yield* fs.exists(destination)).toBeFalsy();
      yield* Command.runWith(command(source, "1.2.3"), { version: "1.2.3" })(
        args
      );
      const saved = yield* Schema.decodeUnknownEffect(SavedGuide)(
        yield* fs.readFileString(`${destination}/setup-steps.json`)
      );
      expect(preview).toEqual({ ...preview, ...saved });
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
      const basic = yield* Schema.decodeUnknownEffect(CatalogReport)(output[0]);
      const detailed = yield* Schema.decodeUnknownEffect(CatalogReport)(
        output[1]
      );
      expect(basic.catalog.addOns).toContainEqual({
        id: "example/add-ons/with-tracking",
      });
      expect(basic.catalog.nodes).toBeUndefined();
      expect(Object.keys(detailed.catalog)).toEqual(
        expect.arrayContaining(["nodes", "edges"])
      );
      expect(output[2]).toContain("Workspace catalog");
      expect(yield* fs.exists(destination)).toBeFalsy();
    }).pipe(Effect.provide([platform, TestConsole.layer]))
);

it.live(
  "reads private registry settings from the folder where the command runs",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { source, destination } = yield* fixture("application");
      yield* commit(source);
      const authorization = "Bearer example";
      const item = {
        name: "banner",
        type: "registry:item",
        meta: {
          nextHydra: { id: "example/add-on/private-banner", kind: "add-on" },
        },
        files: [
          {
            path: "banner.ts",
            target: "~/apps/web/banner.ts",
            type: "registry:file",
            content: "export const banner = 'Campaign';\n",
          },
        ],
      };
      const server = createServer((request, response) => {
        const allowed = request.headers.authorization === authorization;
        response.writeHead(allowed ? 200 : 401, {
          "Content-Type": "application/json",
        });
        response.end(allowed ? JSON.stringify(item) : undefined);
      });
      yield* Effect.acquireRelease(
        Effect.promise(async () => {
          server.listen(0, "127.0.0.1");
          await once(server, "listening");
        }),
        () =>
          Effect.promise(async () => {
            server.close();
            await once(server, "close");
          })
      );
      const { port } = yield* Schema.decodeUnknownEffect(
        Schema.Struct({ port: Schema.Number })
      )(server.address());
      const directory = yield* fs.makeTempDirectoryScoped();
      yield* fs.writeFileString(
        `${directory}/components.json`,
        JSON.stringify({
          registries: {
            "@example": {
              url: `http://127.0.0.1:${port}/{name}.json`,
              headers: { Authorization: authorization },
            },
          },
        })
      );
      yield* Command.runWith(command(directory, "1.2.3"), { version: "1.2.3" })(
        [
          destination,
          "--yes",
          "--repo-url",
          source,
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
          "--add-on",
          "@example/banner",
          "--no-install",
          "--skip-git",
        ]
      );
      expect(
        yield* fs.readFileString(`${destination}/apps/web/banner.ts`)
      ).toBe("export const banner = 'Campaign';\n");
      expect(yield* fs.exists(`${destination}/components.json`)).toBeFalsy();
      const summary = (yield* TestConsole.logLines).at(-1);
      expect(summary).toContain(
        "Run pnpm install in the project directory before setup."
      );
      expect(summary).toContain("pnpm dlx create-next-hydra@1.2.3 setup .");
    }).pipe(Effect.provide([platform, TestConsole.layer]))
);
