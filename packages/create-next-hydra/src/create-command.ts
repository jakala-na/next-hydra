import { Console, Effect, Option, Path, Stdio } from "effect";
import { Argument, Command, Flag, Prompt } from "effect/cli";

import { InvalidComposition } from "./errors.ts";
import type { SelectionRequest } from "./model.ts";
import { acquireRegistry } from "./registry.ts";
import {
  selectionFlags,
  selectionRequestFromOptions,
  sourceFlags,
  sourceRequestFromOptions,
} from "./selection-options.ts";
import {
  printSelection,
  promptProviders,
  promptRecipes,
} from "./selection-prompts.ts";
import { registryIndex, resolveSelection } from "./selection.ts";
import { printSetupInstructions } from "./setup-instructions.ts";
import { Workspaces } from "./workspaces.ts";

export const createCommand = (cwd: string, version = "unknown") =>
  Command.make(
    "create-next-hydra",
    {
      ...selectionFlags(),
      ...sourceFlags(),
      install: Flag.Boolean("install").pipe(
        Flag.withDefault(true),
        Flag.withDescription(
          "Install dependencies after composing files; --no-install leaves them pending."
        )
      ),
      jsonErrors: Flag.Boolean("json-errors").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Print failed-command diagnostics as JSON on stderr."
        )
      ),
      commit: Flag.Boolean("commit").pipe(Flag.withDefault(true)),
      directory: Argument.String("project-directory").pipe(Argument.optional),
      skipGit: Flag.Boolean("skip-git").pipe(Flag.withDefault(false)),
      verbose: Flag.Boolean("verbose").pipe(Flag.withDefault(false)),
      yes: Flag.Boolean("yes").pipe(
        Flag.withAlias("y"),
        Flag.withDefault(false)
      ),
    },
    (options) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const stdio = yield* Stdio.Stdio;
        const interactive =
          !options.yes &&
          (yield* stdio.stdinIsTerminal) &&
          (yield* stdio.stdoutIsTerminal);
        let directory = Option.getOrUndefined(options.directory)?.trim();
        if (!directory) {
          if (!interactive) {
            return yield* new InvalidComposition({
              code: "PROJECT_DIRECTORY_REQUIRED",
              recovery: [
                "Provide the destination directory as a positional argument, for example create-next-hydra my-project --yes.",
              ],
              message:
                "Provide a project directory for noninteractive creation.",
            });
          }
          directory = yield* Prompt.String({
            message: "Where should the project be created?",
            validate: (value) =>
              value.trim()
                ? Effect.succeed(value.trim())
                : Effect.fail("Enter a directory."),
          });
        }
        const explicit = yield* selectionRequestFromOptions(options);
        const destination = path.resolve(cwd, directory);
        const sourceRequest = yield* sourceRequestFromOptions(cwd, options);
        const workspaces = yield* Workspaces;
        yield* workspaces.withSource(
          sourceRequest,
          ({ source, registry: sourceRegistry }) =>
            Effect.gen(function* () {
              const request: SelectionRequest =
                "preset" in explicit
                  ? explicit
                  : {
                      ...explicit,
                      providers: yield* promptProviders(
                        sourceRegistry,
                        explicit.providers,
                        options.without,
                        interactive
                      ),
                    };
              const acquired = yield* acquireRegistry(source.root, {
                inspect: true,
                registry: sourceRegistry,
                selection: request,
              });
              const index = yield* registryIndex(
                acquired.registry,
                acquired.references
              );
              let resolved = yield* resolveSelection(index, request);
              const legacy =
                options.recipes.length === 0 &&
                !Option.isSome(options.preset) &&
                options.addOns.some(
                  (reference) =>
                    index.metadataByName.get(
                      index.references.get(reference) ?? ""
                    )?.legacyRecipeSelection === true
                );
              if (legacy) {
                resolved = {
                  addOns: resolved.addOns,
                  providers: resolved.providers,
                };
                yield* Console.log(
                  "Keeping the explicitly requested legacy recipe assembly. Use --recipe for new buying-context and checkout choices."
                );
              }
              const selection =
                resolved.recipes === undefined
                  ? resolved
                  : yield* promptRecipes(
                      acquired.registry,
                      resolved,
                      interactive,
                      acquired.references
                    );
              yield* printSelection(
                acquired.registry,
                selection,
                acquired.references
              );
              const workspace = yield* (yield* Workspaces).fresh({
                destination,
                inspection: { acquired, sourceRegistry },
                name: path.basename(destination),
                selection,
                source: { kind: "working-tree", root: source.root },
                setup: {
                  cliVersion: version,
                  selection,
                  source:
                    source.kind === "repository"
                      ? { kind: source.kind, commit: source.commit }
                      : { kind: source.kind },
                },
              });
              if (options.verbose) {
                yield* Console.log(
                  options.install
                    ? "Composing files from the inspected source revision, then installing dependencies."
                    : "Composing files from the inspected source revision without installing dependencies."
                );
              }
              let git: "skip" | "commit" | "initialize" = "initialize";
              if (options.skipGit) {
                git = "skip";
              } else if (options.commit) {
                git = "commit";
              }
              const result = yield* workspace.materialize({
                git,
                install: options.install ? "install" : "skip",
              });
              if (result.git?.warning) {
                yield* Console.warn(result.git.warning);
              }
              yield* printSetupInstructions(result.instructions);
              yield* Console.log(
                `Setup steps saved to ${path.join(result.destination, "setup-steps.json")}. Read them again with create-next-hydra setup <project-directory> --json.`
              );
              yield* Console.log(
                `Created ${result.destination}. Dependencies ${result.dependencies}. ${options.install ? "Run pnpm dev from the project directory." : "Run pnpm install from the project directory before development or provisioning commands."}`
              );
            })
        );
      })
  ).pipe(Command.withDescription("Compose an application from the registry."));
