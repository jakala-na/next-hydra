import { Console, Effect, Option, Path, Stdio } from "effect";
import { Argument, Command, Flag, Prompt } from "effect/cli";

import { InvalidComposition } from "./errors.ts";
import {
  acquireRegistry,
  discoverRegistry,
  registryInstructions,
} from "./registry.ts";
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
import { selectRegistryItems } from "./selection.ts";
import {
  groupSetupInstructions,
  printSetupInstructions,
} from "./setup-instructions.ts";
import { setupReceiptFilename } from "./setup-receipt.ts";
import { Workspaces } from "./workspaces.ts";

export const createCommand = (cwd: string, version = "unknown") =>
  Command.make(
    "create-next-hydra",
    {
      ...selectionFlags(),
      ...sourceFlags(),
      commit: Flag.Boolean("commit").pipe(Flag.withDefault(true)),
      directory: Argument.String("project-directory").pipe(Argument.optional),
      dryRun: Flag.Boolean("dry-run").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Resolve the creation selection and setup steps without writing the project, installing dependencies or initializing Git."
        )
      ),
      install: Flag.Boolean("install").pipe(
        Flag.withDefault(true),
        Flag.withDescription(
          "Install dependencies after composing files. With --no-install, pnpm only resolves the lockfile."
        )
      ),
      json: Flag.Boolean("json").pipe(
        Flag.withDefault(false),
        Flag.withDescription("Print the dry-run report as JSON.")
      ),
      jsonErrors: Flag.Boolean("json-errors").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Print failed-command diagnostics as JSON on stderr."
        )
      ),
      skipGit: Flag.Boolean("skip-git").pipe(Flag.withDefault(false)),
      verbose: Flag.Boolean("verbose").pipe(Flag.withDefault(false)),
      yes: Flag.Boolean("yes").pipe(
        Flag.withAlias("y"),
        Flag.withDefault(false),
        Flag.withDescription(
          "Skip prompts. Choose a provider or use --without for each slot. Include any required --recipe choices."
        )
      ),
    },
    (options) =>
      Effect.gen(function* () {
        if (options.json && !options.dryRun) {
          return yield* new InvalidComposition({
            code: "JSON_OUTPUT_REQUIRES_DRY_RUN",
            message:
              "Creation --json requires --dry-run. Use --json-errors for structured errors during creation.",
          });
        }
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
              message:
                "Provide a project directory for noninteractive creation.",
              recovery: [
                "Provide the destination directory as a positional argument, for example create-next-hydra my-project --yes.",
              ],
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
              // Keep stdout machine-readable while preserving native prompts and
              // selection explanations on stderr for JSON previews.
              const console = yield* Console.Console;
              const selectionConsole: Console.Console = options.json
                ? {
                    // oxlint-disable-next-line typescript/no-misused-spread -- A console keeps its methods as own properties.
                    ...console,
                    log: (...values: readonly unknown[]) => {
                      console.error(...values);
                    },
                  }
                : console;
              const discovery = interactive
                ? yield* discoverRegistry(cwd, sourceRegistry)
                : undefined;
              const request = {
                ...explicit,
                providers: yield* promptProviders(
                  discovery?.registry ?? sourceRegistry,
                  explicit.providers,
                  options.without,
                  interactive
                ).pipe(
                  Effect.provideService(Console.Console, selectionConsole)
                ),
              };
              const inspected = yield* acquireRegistry(source.root, {
                inspect: true,
                registry: sourceRegistry,
                registryConfigDirectory: cwd,
                selection: request,
              });
              // Overlay unselected publisher choices on the actual provider graph.
              // Only acquired artifacts can supply files or setup instructions.
              const menu =
                discovery && discovery.publishers.length > 0
                  ? (yield* discoverRegistry(
                      cwd,
                      inspected.registry,
                      inspected.references,
                      discovery.publishers
                    )).registry
                  : inspected.registry;
              const selection = yield* promptRecipes(
                menu,
                request,
                interactive,
                inspected.references
              ).pipe(Effect.provideService(Console.Console, selectionConsole));
              const acquired =
                menu === inspected.registry
                  ? inspected
                  : yield* acquireRegistry(
                      source.root,
                      { registry: sourceRegistry, selection },
                      inspected
                    );
              yield* printSelection(
                acquired.registry,
                selection,
                acquired.references
              ).pipe(Effect.provideService(Console.Console, selectionConsole));
              if (options.dryRun) {
                const selected = yield* selectRegistryItems(
                  acquired.registry,
                  selection,
                  acquired.references
                );
                const instructions = yield* registryInstructions(
                  selected.selectedItems
                );
                const initialization = options.commit ? "commit" : "initialize";
                const report = {
                  actions: {
                    git: options.skipGit ? "skip" : initialization,
                    install: options.install,
                  },
                  cliVersion: version,
                  destination,
                  format: "workspace-creation-preview",
                  groups: groupSetupInstructions(instructions),
                  items: selected.selectedItems.map((item) => item.name),
                  selection,
                  source:
                    source.kind === "repository"
                      ? { kind: source.kind, commit: source.commit }
                      : { kind: source.kind },
                  version: 1,
                };
                if (options.json) {
                  return yield* Console.log(JSON.stringify(report));
                }
                yield* Console.log(
                  `Dry run for ${destination}. No project files, dependency installation or Git initialization performed.`
                );
                yield* printSetupInstructions(instructions);
                return;
              }
              const workspace = yield* (yield* Workspaces).fresh({
                destination,
                inspection: { acquired, sourceRegistry },
                name: path.basename(destination),
                selection,
                setup: {
                  cliVersion: version,
                  selection,
                  source:
                    source.kind === "repository"
                      ? { kind: source.kind, commit: source.commit }
                      : { kind: source.kind },
                },
                source: { kind: "working-tree", root: source.root },
              });
              if (options.verbose) {
                yield* Console.log(
                  options.install
                    ? "Composing files from the inspected source revision, then installing dependencies."
                    : "Composing files and resolving the pnpm lockfile without installing dependencies."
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
                install: options.install ? "install" : "lockfile-only",
              });
              if (result.git?.warning) {
                yield* Console.warn(result.git.warning);
              }
              yield* printSetupInstructions(result.instructions);
              const cliVersion = version === "unknown" ? "latest" : version;
              yield* Console.log(
                [
                  `Created ${result.destination}.`,
                  result.dependencies === "pending"
                    ? "Run pnpm install --frozen-lockfile in the project directory before setup."
                    : "Dependencies installed.",
                  result.instructions.length
                    ? "Follow the setup steps above before starting the app."
                    : "",
                  `Setup saved to ${setupReceiptFilename}. Reopen the guide from the project directory with`,
                  `  pnpm dlx create-next-hydra@${cliVersion} setup .`,
                ]
                  .filter(Boolean)
                  .join("\n")
              );
            })
        );
      })
  ).pipe(Command.withDescription("Compose an application from the registry."));
