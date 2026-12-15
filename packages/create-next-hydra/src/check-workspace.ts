import { NodeRuntime } from "@effect/platform-node";
import { Console, Effect, FileSystem, Path } from "effect";

import {
  prepareApplicationTypes,
  prepareWorkspaceGraphqlTypes,
  typecheckApplications,
} from "./application-typecheck.ts";
import { InvalidComposition } from "./errors.ts";
import { isScriptFile } from "./file-policy.ts";
import { runtime } from "./runtime.ts";
import { findSourceRoot } from "./source-root.ts";
import { Workspaces } from "./workspaces.ts";

const program = Effect.gen(function* () {
  const [name, ...extra] = process.argv.slice(2);
  if (!name || extra.length > 0) {
    return yield* new InvalidComposition({
      message: "Usage: workspace:check <named-workspace>",
    });
  }
  const sourceRoot = yield* findSourceRoot(process.cwd());
  const path = yield* Path.Path;
  const workspace = yield* (yield* Workspaces).named({ name, sourceRoot });
  const before = yield* workspace.check;
  if (!before.ready) {
    return yield* new InvalidComposition({
      message: `Compose ${name} and install its dependencies before checking generated code.`,
    });
  }
  const destination = path.join(sourceRoot, "workspaces", name);
  const graphql = yield* prepareWorkspaceGraphqlTypes(destination);
  yield* prepareApplicationTypes(destination);
  const after = yield* workspace.check;
  if (!after.ready) {
    return yield* new InvalidComposition({
      message: `Workspace ${name} changed during type generation.`,
    });
  }
  const { files: origins } = yield* workspace.explain();
  const fs = yield* FileSystem.FileSystem;
  // Root files configure tools that load them directly. They belong to no
  // TypeScript project.
  const templates = origins.filter(
    (file) =>
      file.origin.kind === "template" &&
      isScriptFile(file.target) &&
      file.target.includes("/")
  );
  const candidates = new Set([
    ...origins
      .filter((file) => /^apps\/[^/]+\/tsconfig\.json$/u.test(file.target))
      .map((file) => path.dirname(file.target)),
    "tests/e2e",
    ...templates
      .filter((file) => file.target.startsWith("packages/"))
      .map((file) => file.target.split("/").slice(0, 2).join("/")),
  ]);
  const directories = yield* Effect.filter([...candidates], (directory) =>
    fs.exists(path.join(destination, directory, "tsconfig.json"))
  );
  const results = yield* typecheckApplications(
    directories.map((directory) =>
      path.join(destination, directory, "tsconfig.json")
    ),
    templates.map((file) => path.join(destination, file.target)),
    graphql
  );
  for (const [config, status] of results) {
    const directory = path.relative(destination, path.dirname(config));
    yield* Console.log(
      status === "pending"
        ? `PENDING: ${name}: ${directory} needs provider GraphQL declarations. Generate the schema in the provider package's gql directory.`
        : `PASS: ${name}: ${directory} full typecheck`
    );
  }
});
NodeRuntime.runMain(program.pipe(Effect.scoped, Effect.provide(runtime)));
