import { Effect, Option, Path } from "effect";
import { Flag } from "effect/cli";

import { InvalidComposition } from "./errors.ts";
import type { Selection } from "./model.ts";
import { parseRecipeFlags } from "./selection-prompts.ts";

export const providerSlots = ["auth", "cms", "commerce", "search"] as const;

export const selectionFlags = () => ({
  addOns: Flag.String("add-on").pipe(
    Flag.atLeast(0),
    Flag.withDescription("Include an add-on. Repeat for each one.")
  ),
  auth: Flag.String("auth").pipe(
    Flag.optional,
    Flag.withDescription("Choose a sign-in provider. Stores require sign-in.")
  ),
  cms: Flag.String("cms").pipe(
    Flag.optional,
    Flag.withDescription("Choose a CMS. The web app requires one.")
  ),
  commerce: Flag.String("commerce").pipe(
    Flag.optional,
    Flag.withDescription("Choose a commerce provider for a store.")
  ),
  recipes: Flag.String("recipe").pipe(
    Flag.atLeast(0),
    Flag.withDescription(
      "Select <group>=<choice>; repeat for multiple groups or choices."
    )
  ),
  search: Flag.String("search").pipe(
    Flag.optional,
    Flag.withDescription(
      "Choose a search provider. Search is optional for stores too."
    )
  ),
  without: Flag.Literals("without", providerSlots).pipe(
    Flag.atLeast(0),
    Flag.withDescription(
      "Omit an optional service, for example --without search. Repeat for each service to omit."
    )
  ),
});

export const sourceFlags = () => ({
  ref: Flag.String("ref").pipe(Flag.optional),
  repository: Flag.String("repo-url").pipe(
    Flag.withDefault("https://github.com/jakala-na/next-hydra.git")
  ),
});

export interface SelectionOptions {
  readonly addOns: readonly string[];
  readonly auth: Option.Option<string>;
  readonly cms: Option.Option<string>;
  readonly commerce: Option.Option<string>;
  readonly recipes: readonly string[];
  readonly search: Option.Option<string>;
  readonly without: readonly (typeof providerSlots)[number][];
}

export const selectionRequestFromOptions = Effect.fn(
  "CLI.selectionRequestFromOptions"
)(function* (options: SelectionOptions) {
  const providers = Object.fromEntries(
    providerSlots.flatMap((slot) => {
      const value = Option.getOrUndefined(options[slot]);
      return value === undefined ? [] : [[slot, value]];
    })
  );
  const collisions = options.without.filter(
    (slot) => providers[slot] !== undefined
  );
  if (collisions.length) {
    return yield* new InvalidComposition({
      code: "PROVIDER_SELECTED_AND_EXCLUDED",
      details: { slots: collisions },
      message: `Provider slots cannot be selected and excluded together: ${collisions.join(", ")}.`,
      recovery: [
        "Keep either the provider flag or --without for each reported slot, then retry.",
      ],
    });
  }
  const recipes = yield* parseRecipeFlags(options.recipes);
  return { addOns: options.addOns, providers, recipes } satisfies Selection;
});

export const sourceRequestFromOptions = Effect.fn(
  "CLI.sourceRequestFromOptions"
)(function* (
  cwd: string,
  options: { readonly repository: string; readonly ref: Option.Option<string> }
) {
  const path = yield* Path.Path;
  const repository =
    path.isAbsolute(options.repository) || /^[^/]+:/u.test(options.repository)
      ? options.repository
      : path.resolve(cwd, options.repository);
  return {
    kind: "repository" as const,
    ref: Option.getOrUndefined(options.ref),
    repository,
  };
});
