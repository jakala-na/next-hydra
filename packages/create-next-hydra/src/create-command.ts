import { Console, Effect, Option, Path, Stdio } from "effect";
import { Argument, Command, Flag, Prompt } from "effect/cli";

import { InvalidComposition } from "./errors.ts";
import type { SelectionRequest } from "./model.ts";
import { acquireRegistry } from "./registry.ts";
import {
  parseRecipeFlags,
  printSelection,
  promptProviders,
  promptRecipes,
} from "./selection-prompts.ts";
import { registryIndex, resolveSelection } from "./selection.ts";
import { printSetupInstructions } from "./setup-instructions.ts";
import { Workspaces } from "./workspaces.ts";

const slots = ["auth", "cms", "commerce", "search"] as const;

export const createCommand = (cwd: string) =>
  Command.make(
    "create-next-hydra",
    {
      addOns: Flag.String("add-on").pipe(Flag.atLeast(0)),
      auth: Flag.String("auth").pipe(Flag.optional),
      cms: Flag.String("cms").pipe(Flag.optional),
      commerce: Flag.String("commerce").pipe(Flag.optional),
      commit: Flag.Boolean("commit").pipe(Flag.withDefault(true)),
      directory: Argument.String("project-directory").pipe(Argument.optional),
      preset: Flag.String("preset").pipe(Flag.optional),
      recipes: Flag.String("recipe").pipe(
        Flag.atLeast(0),
        Flag.withDescription(
          "Select a recipe with <group>=<choice>; repeat for multiple groups or choices."
        )
      ),
      ref: Flag.String("ref").pipe(Flag.optional),
      repository: Flag.String("repo-url").pipe(
        Flag.withDefault("https://github.com/jakala-na/next-hydra.git")
      ),
      search: Flag.String("search").pipe(Flag.optional),
      skipGit: Flag.Boolean("skip-git").pipe(Flag.withDefault(false)),
      verbose: Flag.Boolean("verbose").pipe(Flag.withDefault(false)),
      without: Flag.Literals("without", slots).pipe(Flag.atLeast(0)),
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
        const selected = {
          auth: Option.getOrUndefined(options.auth),
          cms: Option.getOrUndefined(options.cms),
          commerce: Option.getOrUndefined(options.commerce),
          search: Option.getOrUndefined(options.search),
        };
        if (
          slots.some(
            (slot) =>
              options.without.includes(slot) && selected[slot] !== undefined
          )
        ) {
          return yield* new InvalidComposition({
            message:
              "A provider slot cannot be selected and excluded together.",
          });
        }
        if (
          Option.isSome(options.preset) &&
          (options.without.length || slots.some((slot) => selected[slot]))
        ) {
          return yield* new InvalidComposition({
            message:
              "--preset cannot be combined with provider or --without flags.",
          });
        }
        const requestedRecipes = yield* parseRecipeFlags(options.recipes);
        const destination = path.resolve(cwd, directory);
        // Git treats a colon before the first slash as remote syntax (URLs or scp).
        const repository =
          path.isAbsolute(options.repository) ||
          /^[^/]+:/u.test(options.repository)
            ? options.repository
            : path.resolve(cwd, options.repository);
        const workspaces = yield* Workspaces;
        yield* workspaces.withSource(
          {
            kind: "repository",
            ref: Option.getOrUndefined(options.ref),
            repository,
          },
          ({ source, registry: sourceRegistry }) =>
            Effect.gen(function* () {
              let request: SelectionRequest;
              if (Option.isSome(options.preset)) {
                request = {
                  addOns: options.addOns,
                  preset: options.preset.value,
                };
                if (options.recipes.length > 0) {
                  request = { ...request, recipes: requestedRecipes };
                }
              } else {
                request = {
                  addOns: options.addOns,
                  providers: yield* promptProviders(
                    sourceRegistry,
                    selected,
                    options.without,
                    interactive
                  ),
                  recipes: requestedRecipes,
                };
              }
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
              });
              if (options.verbose) {
                yield* Console.log(
                  "Composing files from the inspected source revision, then installing dependencies."
                );
              }
              let git: "skip" | "commit" | "initialize" = "initialize";
              if (options.skipGit) {
                git = "skip";
              } else if (options.commit) {
                git = "commit";
              }
              const result = yield* workspace.materialize({ git });
              if (result.git?.warning) {
                yield* Console.warn(result.git.warning);
              }
              yield* printSetupInstructions(result.instructions);
              yield* Console.log(
                `Created ${result.destination}. Dependencies ${result.dependencies}. Run pnpm dev from the project directory.`
              );
            })
        );
      })
  ).pipe(Command.withDescription("Compose an application from the registry."));
