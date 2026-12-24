import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { workspaceEnvironment } from "./environment.ts";

// Consume the executable and real application sources, not private constructor
// functions or an expected inventory of provider files.
const run = Effect.fn("scaffoldE2E.run")(function* (
  cwd: string,
  executable: string,
  args: readonly string[]
) {
  const processes = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* processes.spawn(
    ChildProcess.make(executable, args, {
      cwd,
      env: workspaceEnvironment,
      extendEnv: false,
      stderr: "pipe",
      stdin: "ignore",
      stdout: "pipe",
    })
  );
  const [code, stdout, stderr] = yield* Effect.all(
    [
      child.exitCode,
      Stream.mkString(Stream.decodeText(child.stdout)),
      Stream.mkString(Stream.decodeText(child.stderr)),
    ],
    { concurrency: "unbounded" }
  );
  if (code !== 0) {
    return yield* Effect.die(
      new Error(
        `${executable} ${args.join(" ")} exited ${code}\n${stdout}\n${stderr}`
      )
    );
  }
  return stdout;
});

// Resolve the editor settings against the installed project, outside this checkout.
const editorTools = Effect.fn("scaffoldE2E.editorTools")(function* (
  target: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const vscode = yield* Schema.decodeEffect(
    Schema.fromJsonString(Schema.Struct({ "js/ts.tsdk.path": Schema.String }))
  )(yield* fs.readFileString(path.join(target, ".vscode/settings.json")));
  const sdk = path.resolve(target, vscode["js/ts.tsdk.path"]);
  const zed = yield* Schema.decodeEffect(
    Schema.fromJsonString(
      Schema.Struct({
        lsp: Schema.Struct({
          "typescript-language-server": Schema.Struct({
            binary: Schema.Struct({ path: Schema.String }),
          }),
        }),
      })
    )
  )(yield* fs.readFileString(path.join(target, ".zed/settings.json")));
  const server = zed.lsp["typescript-language-server"].binary;
  return {
    sdk: yield* fs.realPath(sdk),
    serverHelp: yield* run(target, path.resolve(target, server.path), [
      "--help",
    ]),
  };
});

// Snapshot Git-visible source into a disposable repository so creation uses its
// real Git acquisition boundary, including current uncommitted changes.
// Ignored credentials and local materialized applications are not copied.
const sourceRepository = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const checkout = path.resolve(import.meta.dirname, "../../../..");
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "scaffold-e2e-" });
  const source = path.join(root, "source");
  yield* fs.makeDirectory(source);
  const files = yield* run(checkout, "git", [
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
  ]);
  yield* Effect.forEach(
    new Set(files.split("\0").filter(Boolean)),
    (relative) =>
      Effect.gen(function* () {
        const original = path.join(checkout, relative);
        if (!(yield* fs.exists(original))) {
          return;
        }
        const target = path.join(source, relative);
        yield* fs.makeDirectory(path.dirname(target), { recursive: true });
        yield* fs.copyFile(original, target);
      }),
    { concurrency: 16 }
  );
  yield* run(source, "git", ["init", "-q"]);
  yield* run(source, "git", ["add", "."]);
  yield* run(source, "git", [
    "-c",
    "user.name=Scaffold Test",
    "-c",
    "user.email=test@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "-c",
    "core.hooksPath=/dev/null",
    // A local clone hardlinks loose objects. Background repacking after
    // commit can remove those objects during the clone or race cleanup.
    "-c",
    "maintenance.auto=false",
    "commit",
    "-qm",
    "Application source",
  ]);
  return {
    cli: path.join(checkout, "packages/create-next-hydra/dist/cli.js"),
    source,
    target: path.join(root, "application"),
  };
});

const scaffold = (cms: string, auth?: string, search = auth !== undefined) =>
  Effect.gen(function* () {
    const { cli, source, target } = yield* sourceRepository;
    yield* run(source, process.execPath, [
      cli,
      target,
      "--repo-url",
      ".",
      "--yes",
      "--skip-git",
      "--cms",
      cms,
      ...(search ? ["--search", "algolia"] : ["--without", "search"]),
      ...(auth
        ? [
            "--auth",
            auth,
            "--commerce",
            "commercetools",
            "--recipe",
            "commerce.purchasing=b2b",
            "--recipe",
            "administration.host=admin",
          ]
        : ["--without", "auth", "--without", "commerce"]),
    ]);
    return target;
  });

for (const cms of ["contentstack", "drupal"]) {
  it.live(
    `installs and typechecks ${cms} Content search without Commerce`,
    () =>
      Effect.gen(function* () {
        const target = yield* scaffold(cms, undefined, true);
        yield* run(target, "pnpm", ["run", "typecheck", "--continue=always"]);
        yield* run(target, "pnpm", ["--filter", "@repo/search", "test"]);
        const help = yield* run(target, "pnpm", [
          "--filter",
          "cli",
          "cli",
          "search",
          "--help",
        ]);
        expect(help).toContain("provision");
        expect(help).not.toMatch(/\btypes\b/u);
        const plan = yield* run(target, "pnpm", [
          "--filter",
          "cli",
          "cli",
          "search",
          "provision",
          "--locale",
          "en-US",
          "--dry-run",
        ]);
        expect(plan).toContain("CMS content indices");
        expect(plan).toContain("query-suggestions--en-US");
        expect(plan).not.toMatch(/Product/u);
      }).pipe(Effect.provide(NodeServices.layer)),
    { timeout: 600_000 }
  );

  it.live(
    `installs and typechecks a standalone ${cms} CMS site and runs its documented administration command`,
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const target = yield* scaffold(cms);
        const tools = yield* editorTools(target);
        expect(tools.sdk).toBe(
          yield* fs.realPath(path.join(target, "node_modules/typescript"))
        );
        expect(tools.serverHelp).toContain("graphqlsp --stdio");
        if (cms === "drupal") {
          for (const file of [
            "canvas_headless.settings.yml",
            "next.next_site.next_hydra.yml",
          ]) {
            const config = yield* fs.readFileString(
              path.join(
                target,
                "apps/drupal/recipes/next-hydra-base/config",
                file
              )
            );
            expect(config).toContain(
              `https://web.${path.basename(target)}.localhost`
            );
            expect(config).not.toContain("web.next-hydra.localhost");
          }
        }
        yield* run(target, "pnpm", ["run", "typecheck", "--continue=always"]);
        const readme = yield* fs.readFileString(
          path.join(target, "apps/cli/README.md")
        );
        const command = readme
          .split("\n")
          .find((line) => line.startsWith("pnpm ") && line.endsWith(" --help"));
        if (!command) {
          return yield* Effect.die(
            "The installed administration README must document a help command."
          );
        }
        expect(
          (yield* run(target, "pnpm", command.split(" ").slice(1))).trim()
        ).not.toBe("");
      }).pipe(Effect.provide(NodeServices.layer)),
    { timeout: 600_000 }
  );
}

for (const { cms, auth } of [
  { auth: "workos", cms: "contentstack" },
  { auth: "workos", cms: "drupal" },
  { auth: "clerk", cms: "contentstack" },
]) {
  it.live(
    `installs and validates the ${cms}/${auth} storefront as an independent project`,
    () =>
      Effect.gen(function* () {
        const target = yield* scaffold(cms, auth);
        yield* run(target, "pnpm", ["run", "typecheck", "--continue=always"]);
      }).pipe(Effect.provide(NodeServices.layer)),
    { timeout: 600_000 }
  );
}
