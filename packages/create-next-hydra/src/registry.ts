import { isDeepStrictEqual } from "node:util";

import { Effect, FileSystem, Path, Schema } from "effect";
import type { RegistryItem } from "shadcn/schema";

import { InvalidComposition } from "./errors.ts";
import type { RegistryInstruction, SelectionRequest } from "./model.ts";
import {
  registryIndex,
  inspectRegistryItems,
  selectedRecipeGroups,
  recipeReferences,
  resolveSelection,
  selectedConditionalDependencies,
} from "./selection.ts";
import { SetupInstructions } from "./setup-instructions.ts";
import { Shadcn } from "./shadcn.ts";
import type { RegistryCatalog } from "./shadcn.ts";

export const registryInstructions = (
  items: readonly RegistryItem[],
  legacyRecipeGroups?: readonly { readonly id: string }[]
) =>
  Effect.gen(function* () {
    const instructions: RegistryInstruction[] = [];
    for (const item of items) {
      if (item.meta?.setup !== undefined) {
        const setup = yield* Schema.decodeUnknownEffect(SetupInstructions)(
          item.meta.setup
        ).pipe(
          Effect.mapError(
            () =>
              new InvalidComposition({
                message: `Invalid setup instructions: ${item.name}`,
              })
          )
        );
        instructions.push({ item: item.name, setup });
      } else if (item.docs?.trim()) {
        instructions.push({ item: item.name, text: item.docs });
      }
    }
    if (legacyRecipeGroups) {
      instructions.push({
        item: "Legacy recipe selection",
        text: `This selection keeps its existing assembly. To adopt explicit recipe choices, configure ${legacyRecipeGroups.map((group) => group.id).join(" and ")} in the workspace definition. Existing blended storefronts require a deliberate migration.`,
      });
    }
    return instructions;
  });

const emptyRegistry: RegistryCatalog = {
  homepage: "",
  items: [],
  name: "installation",
};

// Keep the acquired artifacts, not just their URLs. Inspection and installation
// must agree even when a remote registry changes during the operation.
export interface AcquiredRegistry {
  readonly registry: RegistryCatalog;
  readonly references: ReadonlyMap<string, string>;
  readonly external: ReadonlySet<string>;
  readonly observed: ReadonlyMap<string, string>;
}

export interface RegistryInspection {
  readonly sourceRegistry: RegistryCatalog;
  readonly acquired: AcquiredRegistry;
}

export const acquireRegistry = Effect.fn("Registry.acquire")(function* (
  cwd: string,
  request:
    | { readonly reference: string }
    | {
        readonly registry: RegistryCatalog;
        readonly selection: SelectionRequest;
        readonly inspect?: boolean;
      },
  previous?: AcquiredRegistry
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const shadcn = yield* Shadcn;
  const initial = "registry" in request ? request.registry : emptyRegistry;
  const registry = {
    ...initial,
    items: [...(previous?.registry.items ?? initial.items)],
  };
  const references = new Map(previous?.references);
  const external = new Set(previous?.external);
  const observed = new Map(previous?.observed);
  const repository =
    /^https:\/\/github\.com\/(?<repository>[^/]+\/[^/]+?)(?:\.git)?\/?$/u.exec(
      initial.homepage ?? ""
    )?.groups?.repository;
  let currentIndex = yield* registryIndex(registry, references);
  const acquire = (reference: string) =>
    Effect.gen(function* () {
      let index = currentIndex;
      let name = index.references.get(reference);
      if (!name) {
        const local = path.resolve(cwd, reference);
        const isLocal = yield* fs.exists(local);
        let resolved = reference;
        if (isLocal) {
          resolved = local;
        } else if (
          repository &&
          !reference.includes("/") &&
          !reference.includes("#")
        ) {
          resolved = `${repository}/${reference}`;
        }
        if (isLocal) {
          observed.set(local, yield* fs.readFileString(local));
        }
        const fetched = yield* shadcn.getRegistryItems([resolved], cwd);
        const [item] = fetched;
        if (!item || fetched.length !== 1) {
          return yield* new InvalidComposition({
            message: "The registry did not return the requested artifact.",
          });
        }
        const existing = registry.items.find(
          (candidate) => candidate.name === item.name
        );
        const replacesSource =
          repository !== undefined &&
          reference.includes("#") &&
          reference.split("#", 1)[0] === `${repository}/${item.name}` &&
          !external.has(item.name);
        if (existing && !isDeepStrictEqual(existing, item) && !replacesSource) {
          return yield* new InvalidComposition({
            message: `Registry artifact name collision: ${item.name}`,
          });
        }
        if (existing) {
          registry.items[registry.items.indexOf(existing)] = item;
        } else {
          registry.items.push(item);
        }
        ({ name } = item);
        references.set(reference, name);
        references.set(resolved, name);
        external.add(name);
        index = yield* registryIndex(registry, references);
        currentIndex = index;
        const metadata = index.metadataByName.get(name);
        if ((metadata?.assets?.length ?? 0) > 0) {
          return yield* new InvalidComposition({
            message:
              "Published artifacts cannot refer to source-only binary assets.",
          });
        }
      }
      return { index, name };
    });
  if ("selection" in request && "preset" in request.selection) {
    yield* acquire(request.selection.preset);
  }
  const selection =
    "selection" in request
      ? yield* resolveSelection(
          yield* registryIndex(registry, references),
          request.selection
        )
      : undefined;
  const pending = "reference" in request ? [request.reference] : [];
  const selectedAddOnIds = new Set<string>();
  const selectedProviderIds = new Set<string>();
  const selectedRecipeIds = new Set<string>();
  if (selection) {
    // Bare local names cannot resolve through a remote registry. Diagnose typos
    // with the same selection validator before asking ShadCN to acquire them.
    const known = yield* registryIndex(registry, references);
    for (const [slot, reference] of Object.entries(selection.providers)) {
      if (!known.references.has(reference) && !/[/:]/u.test(reference)) {
        yield* inspectRegistryItems(
          registry,
          { providers: { [slot]: reference }, addOns: [], recipes: {} },
          references
        );
      }
    }
    for (const reference of selection.addOns) {
      if (!known.references.has(reference) && !/[/:]/u.test(reference)) {
        yield* inspectRegistryItems(
          registry,
          { providers: {}, addOns: [reference], recipes: {} },
          references
        );
      }
    }
    for (const reference of Object.values(selection.providers)) {
      const { index, name } = yield* acquire(reference);
      selectedProviderIds.add(index.metadataByName.get(name)?.id ?? reference);
    }
    // Resolve explicit add-ons before evaluating default recipe exclusions.
    for (const reference of selection.addOns) {
      const { index, name } = yield* acquire(reference);
      selectedAddOnIds.add(index.metadataByName.get(name)?.id ?? reference);
    }
    const inspect = "inspect" in request && request.inspect === true;
    const roots = [
      "app-web",
      ...Object.values(selection.providers),
      ...selection.addOns,
      ...(inspect
        ? [...currentIndex.metadataByName].flatMap(([name, metadata]) =>
            metadata.kind === "add-on" && !metadata.deprecated ? [name] : []
          )
        : []),
    ];
    const observedNames = new Set<string>();
    const readGraph = Effect.fn("Registry.readChoiceGraph")(function* (
      roots: readonly string[]
    ) {
      const queue = [...roots];
      const pass = new Set<string>();
      while (queue.length > 0) {
        const reference = queue.pop();
        if (reference === undefined) {
          continue;
        }
        const { index, name } = yield* acquire(reference);
        if (pass.has(name)) {
          continue;
        }
        pass.add(name);
        observedNames.add(name);
        queue.push(...(index.items.get(name)?.registryDependencies ?? []));
        const metadata = index.metadataByName.get(name);
        if (inspect) {
          queue.push(
            ...(metadata?.recipeGroups ?? []).flatMap((group) =>
              group.choices.map((choice) => choice.recipe)
            )
          );
        }
        queue.push(
          ...(inspect
            ? (metadata?.conditionalDependencies ?? []).flatMap(
                (condition) => condition.items
              )
            : selectedConditionalDependencies(
                metadata,
                selection,
                selectedAddOnIds,
                selectedProviderIds,
                selectedRecipeIds
              ))
        );
      }
    });
    yield* readGraph(roots);
    let recipes: readonly string[] = [];
    let previousCount = -1;
    while (previousCount !== observedNames.size) {
      previousCount = observedNames.size;
      const index = yield* registryIndex(registry, references);
      const groups = yield* selectedRecipeGroups(index, selection);
      const known =
        selection.recipes === undefined
          ? selection
          : {
              ...selection,
              recipes: Object.fromEntries(
                Object.entries(selection.recipes).filter(([id]) =>
                  groups.some((group) => group.id === id)
                )
              ),
            };
      recipes = yield* recipeReferences(groups, known, true);
      for (const reference of recipes) {
        const { index: current, name } = yield* acquire(reference);
        selectedRecipeIds.add(
          current.metadataByName.get(name)?.id ?? reference
        );
      }
      yield* readGraph([
        ...roots,
        ...recipes,
        ...(inspect
          ? groups.flatMap((group) =>
              group.choices.map((choice) => choice.recipe)
            )
          : []),
      ]);
    }
    const finalIndex = yield* registryIndex(registry, references);
    yield* recipeReferences(
      yield* selectedRecipeGroups(finalIndex, selection),
      selection,
      inspect
    );
    pending.push(
      ...recipes,
      "app-web",
      ...Object.values(selection.providers),
      ...selection.addOns
    );
  }
  const visited = new Set<string>();
  while (pending.length) {
    const reference = pending.pop();
    if (reference === undefined || visited.has(reference)) {
      continue;
    }
    visited.add(reference);
    const { index, name } = yield* acquire(reference);
    const item = index.items.get(name);
    pending.push(...(item?.registryDependencies ?? []));
    const metadata = index.metadataByName.get(name);
    if (selection) {
      pending.push(
        ...("inspect" in request && request.inspect
          ? (metadata?.conditionalDependencies ?? []).flatMap(
              (condition) => condition.items
            )
          : []),
        ...selectedConditionalDependencies(
          metadata,
          selection,
          selectedAddOnIds,
          selectedProviderIds,
          selectedRecipeIds
        )
      );
    }
  }
  return { external, observed, references, registry };
});
