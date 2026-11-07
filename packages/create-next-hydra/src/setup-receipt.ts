import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { Console, Effect, FileSystem, Path, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { InvalidComposition } from "./errors.ts";
import { Selection, WorkspaceDefinition } from "./model.ts";
import type { RegistryInstruction } from "./model.ts";
import {
  groupSetupInstructions,
  printSetupInstructions,
  SetupInstructions,
} from "./setup-instructions.ts";

export const setupReceiptFilename = "setup-steps.json";
export const SetupReceipt = Schema.Struct({
  format: Schema.Literal("workspace-setup"),
  version: Schema.Literal(1),
  selection: Selection,
  source: Schema.Union([
    Schema.Struct({
      kind: Schema.Literal("repository"),
      commit: Schema.String,
    }),
    Schema.Struct({ kind: Schema.Literal("working-tree") }),
  ]),
  cliVersion: Schema.String,
  dependencies: Schema.Literals(["pending", "current"]),
  groups: Schema.Array(SetupInstructions),
  stale: Schema.optionalKey(Schema.Boolean),
});
export type SetupReceipt = typeof SetupReceipt.Type;
export type SetupReceiptInput = Pick<
  SetupReceipt,
  "selection" | "source" | "cliVersion"
>;

export const writeSetupReceipt = Effect.fn("CLI.writeSetupReceipt")(function* (
  directory: string,
  input: SetupReceiptInput,
  dependencies: SetupReceipt["dependencies"],
  instructions: readonly RegistryInstruction[]
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const receipt: SetupReceipt = {
    ...input,
    format: "workspace-setup",
    version: 1,
    dependencies,
    groups: groupSetupInstructions(instructions),
  };
  yield* fs.writeFileString(
    path.join(directory, "next-hydra.json"),
    JSON.stringify(input.selection, null, 2) + "\n",
    { flag: "wx" }
  );
  const content = JSON.stringify(receipt);
  yield* fs.writeFileString(
    path.join(directory, setupReceiptFilename),
    content + "\n",
    { flag: "wx" }
  );
  return receipt;
});

/** Imperative Add can install references outside the original composition graph. */
export const invalidateSetupReceipt = Effect.fn("CLI.invalidateSetupReceipt")(
  function* (directory: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const target = path.join(directory, setupReceiptFilename);
    if (!(yield* fs.exists(target))) return;
    const receipt = yield* fs
      .readFileString(target)
      .pipe(
        Effect.flatMap(
          Schema.decodeEffect(
            Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown))
          )
        )
      );
    if (receipt.format !== "workspace-setup" || receipt.stale === true) return;
    const temporary = `${target}.${randomUUID()}.tmp`;
    yield* fs
      .writeFileString(
        temporary,
        JSON.stringify({ ...receipt, stale: true }) + "\n",
        { flag: "wx" }
      )
      .pipe(
        Effect.andThen(fs.rename(temporary, target)),
        Effect.uninterruptible
      );
  }
);

export const readSetupReceipt = Effect.fn("CLI.readSetupReceipt")(function* (
  directory: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const receipt = yield* fs
    .readFileString(path.join(directory, setupReceiptFilename))
    .pipe(
      Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(SetupReceipt)))
    );
  const definition = yield* fs
    .readFileString(path.join(directory, "next-hydra.json"))
    .pipe(
      Effect.flatMap(
        Schema.decodeEffect(Schema.fromJsonString(WorkspaceDefinition))
      )
    );
  const selection = {
    providers: definition.providers,
    addOns: definition.addOns,
    ...(definition.recipes === undefined
      ? {}
      : { recipes: definition.recipes }),
  };
  if (receipt.stale || !isDeepStrictEqual(selection, receipt.selection))
    return yield* new InvalidComposition({
      code: "SETUP_GUIDE_STALE",
      message: receipt.stale
        ? "An imperative add operation may have changed this workspace beyond its recorded composition; the saved setup steps require review."
        : "The saved setup steps describe a different selection from next-hydra.json.",
      details: {
        definition: path.join(directory, "next-hydra.json"),
        guide: path.join(directory, setupReceiptFilename),
      },
      recovery: [
        "Use next-hydra.json as the composition authority; the saved steps describe an older selection.",
        "Compose the intended selection into a separate empty directory with --no-install to obtain fresh guidance, or follow the changed Providers' current setup documentation.",
        "Preserve existing application files while refreshing guidance.",
      ],
    });
  return receipt;
});

export const setupCommand = (cwd: string) =>
  Command.make(
    "setup",
    {
      directory: Argument.String("project-directory").pipe(
        Argument.withDefault(".")
      ),
      json: Flag.Boolean("json").pipe(Flag.withDefault(false)),
    },
    ({ directory, json }) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const receipt = yield* readSetupReceipt(path.resolve(cwd, directory));
        if (json) return yield* Console.log(JSON.stringify(receipt));
        yield* Console.log(
          `Dependencies recorded at composition: ${receipt.dependencies}. These steps describe external setup; they have not been executed.`
        );
        yield* printSetupInstructions(
          receipt.groups.map((group) => ({ item: group.group, setup: group }))
        );
      })
  ).pipe(
    Command.withDescription(
      "Read a created workspace's saved setup steps without provisioning services."
    )
  );
