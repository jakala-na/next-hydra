// oxlint-disable-next-line effecttsgo/node-builtin-import -- Exercise the live HTTP registry transport with a local server.
import { once } from "node:events";
import { createServer } from "node:http";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Schema, Stdio } from "effect";
import { Command } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestConsole } from "effect/testing";

import { command } from "../src/commands.ts";
import { liveWorkspace } from "./fixtures/live-workspace.ts";
import { packageManager } from "./fixtures/package-manager.ts";
import { keyboard } from "./fixtures/terminal.ts";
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
      addOns: Schema.Array(Schema.Struct({ id: Schema.String })),
      edges: Schema.optional(Schema.Array(Schema.Unknown)),
      nodes: Schema.optional(Schema.NonEmptyArray(Schema.Unknown)),
    }),
    format: Schema.Literal("workspace-catalog"),
    version: Schema.Literal(1),
  })
);

const lockfileResolver = Layer.effect(
  ChildProcessSpawner.ChildProcessSpawner,
  Effect.gen(function* () {
    const live = yield* ChildProcessSpawner.ChildProcessSpawner;
    const resolver = yield* packageManager((directory) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* fs.writeFileString(
          `${directory}/pnpm-lock.yaml`,
          "lockfileVersion: '9.0'\n# resolved\n"
        );
        return 0;
      }).pipe(Effect.orDie)
    );
    return ChildProcessSpawner.make((process) => {
      if (process._tag !== "StandardCommand" || process.command !== "pnpm") {
        return live.spawn(process);
      }
      if (
        process.args[0] !== "install" ||
        !process.args.includes("--lockfile-only") ||
        !process.args.includes("--ignore-scripts") ||
        !process.args.includes("--no-frozen-lockfile")
      ) {
        return Effect.die("Expected script-free pnpm lockfile resolution");
      }
      return resolver.spawn(process);
    });
  })
).pipe(Layer.provideMerge(NodeServices.layer));
const platform = liveWorkspace.pipe(Layer.provideMerge(lockfileResolver));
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
      const [preview] = yield* Schema.decodeUnknownEffect(
        Schema.Tuple([CreationPreview])
      )(output);
      expect(preview).toMatchObject({
        actions: { git: "skip", install: false },
        cliVersion: "1.2.3",
        destination,
        source: { kind: "repository" },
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
      expect(
        yield* fs.readFileString(`${destination}/pnpm-lock.yaml`)
      ).toContain("# resolved");
    }).pipe(Effect.provide([platform, TestConsole.layer]))
);

it.live(
  "prints a JSON catalog by default, with optional detail and a human summary",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { source, destination } = yield* fixture("application");
      yield* commit(source);
      for (const flags of [[], ["--graph"], ["--no-json"]]) {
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
        files: [
          {
            path: "banner.ts",
            target: "~/apps/web/banner.ts",
            type: "registry:file",
            content: "export const banner = 'Campaign';\n",
          },
        ],
        meta: {
          nextHydra: { id: "partner/add-on/private-banner", kind: "add-on" },
        },
        name: "banner",
        type: "registry:item",
      };
      const provider = {
        name: "editor",
        type: "registry:item",
        meta: {
          nextHydra: {
            id: "partner/cms/editor",
            kind: "provider",
            slot: "cms",
            binding: { specifier: "workspace:@partner/editor@*" },
          },
        },
      };
      const paths: string[] = [];
      const server = createServer((request, response) => {
        paths.push(request.url ?? "");
        const allowed = request.headers.authorization === authorization;
        response.writeHead(allowed ? 200 : 401, {
          "Content-Type": "application/json",
        });
        const index = {
          homepage: "https://example.com",
          items: [provider, { ...item, files: [] }],
          name: "partner",
        };
        const artifact = request.url === "/cms/editor.json" ? provider : item;
        response.end(
          allowed
            ? JSON.stringify(
                request.url === "/registry.json" ? index : artifact
              )
            : undefined
        );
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
            "@invalid": `http://127.0.0.1:${port}/invalid/{name}.json`,
            "@partner": {
              headers: { Authorization: authorization },
              url: `http://127.0.0.1:${port}/{name}.json`,
            },
          },
        })
      );
      const run = Command.runWith(command(directory, "1.2.3"), {
        version: "1.2.3",
      });
      yield* run(["catalog", "--repo-url", source, "--details"]);
      const discovery = String((yield* TestConsole.logLines).at(-1));
      expect({
        paths: new Set(paths),
        unavailable: discovery.includes('"unavailableRegistries":["invalid"]'),
        listed: discovery.includes('"selectionName":"partner:private-banner"'),
        leaked: discovery.includes(authorization),
      }).toEqual({
        paths: new Set(["/invalid/registry.json", "/registry.json"]),
        unavailable: true,
        listed: true,
        leaked: false,
      });
      yield* run([
        "catalog",
        "--repo-url",
        source,
        "--add-on",
        "partner:private-banner",
      ]);
      expect(paths).toContain("/add-on/private-banner.json");
      yield* run([
        destination,
        "--repo-url",
        source,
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
      ]).pipe(
        Effect.provide([
          keyboard([["return"], ["up", "space", "return"]]),
          Stdio.layerTest({
            stdinIsTerminal: Effect.succeed(true),
            stdoutIsTerminal: Effect.succeed(true),
          }),
        ])
      );
      expect({
        acquiredProvider: paths.includes("/cms/editor.json"),
        banner: yield* fs.readFileString(`${destination}/apps/web/banner.ts`),
        copiedSettings: yield* fs.exists(`${destination}/components.json`),
      }).toEqual({
        acquiredProvider: true,
        banner: "export const banner = 'Campaign';\n",
        copiedSettings: false,
      });
      const summary = (yield* TestConsole.logLines).at(-1);
      expect(summary).toContain(
        "Run pnpm install --frozen-lockfile in the project directory before setup."
      );
      expect(summary).toContain("pnpm dlx create-next-hydra@1.2.3 setup .");
    }).pipe(Effect.provide([platform, TestConsole.layer]))
);
