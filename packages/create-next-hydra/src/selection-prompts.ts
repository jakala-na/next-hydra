import { Console, Effect, Result } from "effect";
import { Prompt } from "effect/cli";

import { InvalidComposition } from "./errors.ts";
import type { Selection } from "./model.ts";
import { recipeValues } from "./recipe-groups.ts";
import {
  resolveSelection,
  selectionName,
  selectionReference,
} from "./selection-names.ts";
import {
  automaticRecipeChoice,
  addOnGraph,
  inspectSelectionGraph,
  nextRecipeQuestion,
  providerFlags,
  recipeChoiceGroups,
  registryIndex,
  selectRegistryItems,
} from "./selection.ts";
import type { RecipeQuestion } from "./selection.ts";
import type { RegistryCatalog } from "./shadcn.ts";

type ProviderSlot = keyof Selection["providers"];

/** Commerce comes before Auth because it can require an Auth provider. */
const providerSlots = ["cms", "commerce", "auth", "search"] as const;

const providerSlotText = {
  auth: { label: "Auth", question: "How will people sign in?" },
  cms: { label: "CMS", question: "Which CMS will you use?" },
  commerce: {
    label: "Commerce",
    question: "Which commerce platform will you use?",
  },
  search: { label: "Search", question: "Which search service will you use?" },
} satisfies Record<ProviderSlot, { label: string; question: string }>;

// Keep publisher choices qualified so acquisition can fetch the artifact
// by its public address, even when a local item has the same title.
function promptOption(
  index: Effect.Success<ReturnType<typeof registryIndex>>,
  name: string,
  slot: string,
  id: string
) {
  const title = index.items.get(name)?.title ?? name;
  if (!name.startsWith("@")) {
    return { title, value: id };
  }
  const value = selectionName(index, slot, id);
  return { title: `${title} (${value})`, value };
}

export const parseRecipeFlags = Effect.fn("Selection.parseRecipeFlags")(
  function* (flags: readonly string[]) {
    const selections = new Map<string, string[]>();
    for (const flag of flags) {
      const separator = flag.indexOf("=");
      const group = flag.slice(0, separator).trim();
      const value = flag.slice(separator + 1).trim();
      if (separator < 1 || !group || !value) {
        return yield* new InvalidComposition({
          code: "INVALID_RECIPE_SYNTAX",
          details: { requested: flag },
          message: `Invalid recipe selection ${flag}. Use --recipe <group>=<choice>.`,
          recovery: [
            "Use --recipe <group>=<choice>. Run catalog --details to discover group and choice names.",
          ],
        });
      }
      selections.set(group, [...(selections.get(group) ?? []), value]);
    }
    return Object.fromEntries(selections);
  }
);

export const promptProviders = Effect.fn("Selection.promptProviders")(
  function* (
    registry: RegistryCatalog,
    explicit: Selection["providers"],
    excluded: readonly ProviderSlot[],
    interactive: boolean
  ) {
    const index = yield* registryIndex(registry);
    const providers: Partial<Record<ProviderSlot, string>> = {};
    for (const slot of providerSlots) {
      const value = explicit[slot];
      if (value !== undefined) {
        providers[slot] = value;
      }
    }
    for (const slot of providerSlots) {
      if (excluded.includes(slot)) {
        continue;
      }
      if (providers[slot] !== undefined) {
        continue;
      }
      const requirements = new Set<string>();
      const pending = [
        "app-web",
        ...Object.values(
          resolveSelection(index, { addOns: [], providers }).providers
        ),
      ];
      const seen = new Set<string>();
      while (pending.length > 0) {
        const reference = pending.pop();
        const name =
          reference === undefined ? undefined : index.references.get(reference);
        if (name === undefined || seen.has(name)) {
          continue;
        }
        seen.add(name);
        const requirement =
          index.metadataByName.get(name)?.providerSlots?.[slot];
        if (requirement) {
          requirements.add(requirement);
        }
        pending.push(...(index.items.get(name)?.registryDependencies ?? []));
      }
      if (requirements.has("required") && requirements.has("forbidden")) {
        return yield* new InvalidComposition({
          message: `The selected recipes both require and forbid a ${slot} provider.`,
        });
      }
      if (!interactive) {
        const flags = requirements.has("forbidden")
          ? []
          : providerFlags(index, slot);
        if (!requirements.has("required")) {
          flags.push(`--without ${slot}`);
        }
        return yield* new InvalidComposition({
          code: "PROVIDER_SLOT_UNANSWERED",
          details: { slot },
          message: `Missing choice for ${providerSlotText[slot].label}.`,
          recovery: [
            flags.length
              ? `Choose ${new Intl.ListFormat("en", { type: "disjunction" }).format(flags)}.`
              : `No ${slot} provider is available in this registry.`,
          ],
        });
      }
      if (requirements.has("forbidden")) {
        continue;
      }
      const choices = [...index.metadataByName].flatMap(([name, metadata]) =>
        metadata.kind === "provider" && metadata.slot === slot
          ? [promptOption(index, name, slot, metadata.id)]
          : []
      );
      if (!requirements.has("required")) {
        choices.push({ title: "None", value: "" });
      }
      if (choices.length === 0) {
        return yield* new InvalidComposition({
          message: `No ${slot} provider is available in this registry.`,
        });
      }
      const answer = yield* Prompt.Select({
        choices,
        message: providerSlotText[slot].question,
      });
      if (answer) {
        providers[slot] = answer;
      }
    }
    return providers;
  }
);

const askRecipeGroup = Effect.fn("Selection.askRecipeGroup")(function* (
  group: RecipeQuestion,
  interactive: boolean
) {
  const available = group.choices.filter(
    (choice) => choice.disabledReason === undefined
  );
  if (available.length < group.min) {
    return yield* new InvalidComposition({
      code: "INCOMPATIBLE_RECIPE_GROUP",
      details: {
        choices: group.choices.map((choice) => ({
          value: choice.value,
          reason: choice.disabledReason,
        })),
        group: group.id,
      },
      message: `${group.title}: no compatible selection is available. ${group.choices.map((choice) => `${choice.title}: ${choice.disabledReason ?? "available"}`).join("; ")}`,
    });
  }
  const single = automaticRecipeChoice(group);
  if (single) {
    yield* Console.log(`Selected ${single.title} (required).`);
    for (const unavailable of group.choices.filter(
      (choice) => choice.disabledReason !== undefined
    )) {
      yield* Console.log(
        `${unavailable.title} is unavailable: ${unavailable.description ?? unavailable.disabledReason}`
      );
    }
    return [single.value];
  }
  if (!interactive) {
    if (group.min === 0) {
      return [];
    }
    return yield* new InvalidComposition({
      code: "RECIPE_REQUIRED",
      details: {
        available: available.map((choice) => choice.value),
        group: group.id,
        max: group.max,
        min: group.min,
      },
      message: `${group.title}: use --recipe ${group.id}=<choice>. Available: ${available.map((choice) => choice.value).join(", ")}.`,
      recovery: [
        `Select --recipe ${group.id}=<choice> from the compatible choices. Ask the user if the available choices change the requested outcome.`,
      ],
    });
  }
  const choices = group.choices.map((choice) => ({
    description: choice.description,
    disabled: choice.disabledReason !== undefined,
    title:
      choice.disabledReason === undefined
        ? choice.title
        : `${choice.title} — unavailable: ${choice.description ?? choice.disabledReason}`,
    value: choice.value,
  }));
  if (group.max === 1) {
    if (group.min === 0) {
      choices.push({
        description: undefined,
        disabled: false,
        title: "None",
        value: "",
      });
    }
    const value = yield* Prompt.Select({ choices, message: group.title });
    return value.length > 0 ? [value] : [];
  }
  return yield* Prompt.MultiSelect({
    choices,
    max: group.max,
    message: group.title,
    min: group.min,
  });
});

const askRecipeGroups = Effect.fn("Selection.askRecipeGroups")(function* (
  registry: RegistryCatalog,
  initial: Selection,
  interactive: boolean,
  references: ReadonlyMap<string, string>
) {
  const answers = new Map<string, readonly string[]>(
    Object.entries(initial.recipes ?? {})
  );
  let selection: Selection = {
    ...initial,
    recipes: Object.fromEntries(answers),
  };
  while (true) {
    const groups = yield* recipeChoiceGroups(registry, selection, references);
    const group = nextRecipeQuestion(groups, selection);
    if (group === undefined) {
      break;
    }
    answers.set(group.id, yield* askRecipeGroup(group, interactive));
    selection = { ...initial, recipes: Object.fromEntries(answers) };
  }
  return selection;
});

/** Required recipe questions and optional capabilities share the planner's rules. */
export const promptRecipes = Effect.fn("Selection.promptRecipes")(function* (
  registry: RegistryCatalog,
  initial: Selection,
  interactive: boolean,
  references: ReadonlyMap<string, string> = new Map()
) {
  let selection = yield* askRecipeGroups(
    registry,
    initial,
    interactive,
    references
  );
  yield* selectRegistryItems(registry, selection, references);
  if (interactive) {
    const index = yield* registryIndex(registry, references);
    const choices = [];
    const fixedSelection = resolveSelection(index, selection);
    for (const [name, metadata] of index.metadataByName) {
      if (
        metadata.kind !== "add-on" ||
        fixedSelection.addOns.some(
          (reference) => index.references.get(reference) === name
        )
      ) {
        continue;
      }
      const outcome = yield* addOnGraph(
        index,
        fixedSelection,
        metadata.id
      ).pipe(
        Effect.flatMap((graph) => inspectSelectionGraph(index, graph)),
        Effect.result
      );
      if (Result.isSuccess(outcome)) {
        choices.push(promptOption(index, name, "add-on", metadata.id));
      }
    }
    if (choices.length > 0) {
      const extra = yield* Prompt.MultiSelect({
        choices,
        message: "Which add-ons do you want? (optional)",
        min: 0,
      });
      selection = { ...selection, addOns: [...selection.addOns, ...extra] };
      selection = yield* askRecipeGroups(
        registry,
        selection,
        interactive,
        references
      );
    }
  }
  yield* selectRegistryItems(registry, selection, references);
  return selection;
});

export const printSelection = Effect.fn("Selection.printSelection")(function* (
  registry: RegistryCatalog,
  selection: Selection,
  references: ReadonlyMap<string, string> = new Map()
) {
  const index = yield* registryIndex(registry, references);
  const title = (reference: string) =>
    index.items.get(index.references.get(reference) ?? "")?.title ?? reference;
  const groups = yield* recipeChoiceGroups(
    registry,
    { ...selection, recipes: selection.recipes ?? {} },
    references
  );
  const lines = [
    "Application selection",
    ...providerSlots.flatMap((slot) => {
      const provider = selection.providers[slot];
      return provider === undefined
        ? []
        : [
            `  ${providerSlotText[slot].label}: ${title(selectionReference(index, slot, provider))}`,
          ];
    }),
  ];
  for (const group of groups) {
    const values = recipeValues(selection.recipes, group.id);
    if (values) {
      lines.push(
        `  ${group.title} ${group.choices
          .filter((choice) => values.includes(choice.value))
          .map((choice) => choice.title)
          .join(", ")}`
      );
    }
  }
  if (selection.addOns.length > 0) {
    lines.push(
      `  Add-ons: ${selection.addOns.map((value) => title(selectionReference(index, "add-on", value))).join(", ")}`
    );
  }
  yield* Console.log(lines.join("\n"));
});
