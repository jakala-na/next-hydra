import { NodeRuntime } from "@effect/platform-node";
import { Console, Effect, Schema } from "effect";

import { affectedWorkspaces } from "./affected-workspaces.ts";
import { InvalidComposition } from "./errors.ts";
import { runtime } from "./runtime.ts";
import { findSourceRoot } from "./source-root.ts";
import { executeCommand } from "./workspace-command.ts";

/** Prints the named workspaces a CI run must check, as a JSON array. */
const program = Effect.gen(function* () {
  const [argument, ...extra] = process.argv.slice(2);
  const revision = /^--changed-from=(?<revision>[a-f\d]{40,64})$/u.exec(
    argument ?? ""
  )?.groups?.revision;
  if (extra.length > 0 || (argument !== undefined && revision === undefined)) {
    return yield* new InvalidComposition({
      message:
        "Usage: list-affected-workspaces.js [--changed-from=<commit-sha>]",
    });
  }
  const root = yield* findSourceRoot(process.cwd());
  const files =
    revision === undefined
      ? undefined
      : (yield* executeCommand(root, "git", [
          "diff",
          "--no-renames",
          "--name-only",
          "--diff-filter=ACMRD",
          "-z",
          revision,
          "HEAD",
          "--",
        ]))
          .split("\0")
          .filter(Boolean);
  yield* Console.log(
    yield* Schema.encodeEffect(
      Schema.fromJsonString(Schema.Array(Schema.String))
    )(yield* affectedWorkspaces(root, files))
  );
});
NodeRuntime.runMain(program.pipe(Effect.provide(runtime)));
