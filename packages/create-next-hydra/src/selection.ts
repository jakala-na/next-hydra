import {
  Array as EffectArray,
  Effect,
  Equal,
  Order,
  Result,
  Schema,
} from "effect";
import type { RegistryItem } from "shadcn/schema";

import { IncompatibleSelection, InvalidComposition } from "./errors.ts";
import { relativeFile } from "./files.ts";
import type { Selection } from "./model.ts";
import type {
  PackageRequirement,
  PackageRequirementTarget,
} from "./packages.ts";
import { RecipeGroup, recipeValues } from "./recipe-groups.ts";
import { resolveSelection, selectionName } from "./selection-names.ts";
import type { RegistryCatalog } from "./shadcn.ts";
import type {
  TypeScriptAlias,
  TypeScriptAliasTarget,
} from "./typescript-paths.ts";

const manifestTarget = Effect.fn("Composition.manifestTarget")(function* (
  cwd: string
) {
  return cwd === "."
    ? "package.json"
    : `${yield* relativeFile(cwd)}/package.json`;
});

export const DependencySection = Schema.Literals([
  "dependencies",
  "devDependencies",
  "optionalDependencies",
]);
const equalGroups = Schema.toEquivalence(RecipeGroup);
const SlotRequirement = Schema.Literals(["required", "optional", "forbidden"]);
const ProviderSlot = Schema.Literals(["auth", "cms", "commerce", "search"]);
export const providerAliases = {
  auth: "@repo/auth",
  cms: "@repo/cms",
  commerce: "@repo/commerce-provider",
  search: "@repo/search-provider",
} as const;
const Metadata = Schema.Struct({
  assets: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        source: Schema.NonEmptyString,
        target: Schema.NonEmptyString,
      })
    )
  ),
  binding: Schema.optionalKey(
    Schema.Struct({
      sourcePath: Schema.optionalKey(Schema.NonEmptyString),
      specifier: Schema.NonEmptyString,
    })
  ),
  compatibility: Schema.optionalKey(
    Schema.Struct({
      conflicts: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
      requires: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
      requiresCapabilities: Schema.optionalKey(
        Schema.Array(Schema.NonEmptyString)
      ),
      provides: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
    })
  ),
  conditionalDependencies: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        providerIds: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
        excludeAddOns: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
        excludeProviders: Schema.optionalKey(Schema.Array(ProviderSlot)),
        recipeIds: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
        recipeChoices: Schema.optionalKey(
          Schema.Record(Schema.NonEmptyString, Schema.NonEmptyString)
        ),
        addOnIds: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
        items: Schema.NonEmptyArray(Schema.NonEmptyString),
        providers: Schema.NonEmptyArray(ProviderSlot),
      })
    )
  ),
  id: Schema.NonEmptyString,
  kind: Schema.Literals(["provider", "package", "recipe", "add-on"]),
  packages: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        cwd: Schema.NonEmptyString,
        name: Schema.NonEmptyString,
        section: DependencySection,
        specifier: Schema.NonEmptyString,
      })
    )
  ),
  pnpmPatches: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        dependency: Schema.NonEmptyString,
        path: Schema.NonEmptyString,
      })
    )
  ),
  providerDependencies: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        cwd: Schema.NonEmptyString,
        section: DependencySection,
        slot: ProviderSlot,
      })
    )
  ),
  providerSlots: Schema.optionalKey(
    Schema.Struct({
      auth: Schema.optionalKey(SlotRequirement),
      cms: Schema.optionalKey(SlotRequirement),
      commerce: Schema.optionalKey(SlotRequirement),
      search: Schema.optionalKey(SlotRequirement),
    })
  ),
  recipeGroups: Schema.optionalKey(Schema.Array(RecipeGroup)),
  slot: Schema.optionalKey(ProviderSlot),
  typeScriptAliases: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        alias: Schema.NonEmptyString,
        cwd: Schema.NonEmptyString,
        sourcePath: Schema.NonEmptyString,
      })
    )
  ),
});
export const decodeMetadata = (item: RegistryItem) =>
  Schema.decodeUnknownEffect(Metadata)(item.meta?.nextHydra, {
    onExcessProperty: "error",
  }).pipe(
    Effect.mapError(
      () =>
        new InvalidComposition({
          message: `Unsupported or invalid selection metadata: ${item.name}`,
        })
    )
  );

type RegistryIndex = Effect.Success<ReturnType<typeof registryIndex>>;

export function providerFlags(
  index: RegistryIndex,
  slot: keyof Selection["providers"]
) {
  return [...index.metadataByName.values()]
    .filter((item) => item.kind === "provider" && item.slot === slot)
    .map(({ id }) => `--${slot} ${selectionName(index, slot, id)}`);
}

const validateProviderRequirements = Effect.fn(
  "Composition.validateProviderRequirements"
)(function* (
  metadata: typeof Metadata.Type,
  selection: Selection,
  index: RegistryIndex
) {
  for (const slot of ["auth", "cms", "commerce", "search"] as const) {
    const requirement = metadata.providerSlots?.[slot];
    const present = selection.providers[slot] !== undefined;
    if (
      (requirement === "required" && !present) ||
      (requirement === "forbidden" && present)
    ) {
      const flags = providerFlags(index, slot);
      let recovery = `Omit this provider with --without ${slot}.`;
      if (requirement === "required") {
        recovery = flags.length
          ? `Choose ${flags.join(" or ")} instead of --without ${slot}.`
          : `This registry has no ${slot} provider. Choose a different registry or remove the selection that requires it.`;
      }
      return yield* new InvalidComposition({
        code:
          requirement === "required"
            ? "PROVIDER_REQUIRED"
            : "PROVIDER_FORBIDDEN",
        details: { requirement, selection: metadata.id, slot },
        message: `${metadata.id} ${requirement === "required" ? "requires" : "forbids"} ${slot === "auth" ? "an" : "a"} ${slot} provider`,
        recovery: [recovery],
      });
    }
  }
});

const resolvePackageBindings = Effect.fn("Composition.resolvePackageBindings")(
  function* (
    index: RegistryIndex,
    selectedItems: readonly RegistryItem[],
    selection: Selection
  ) {
    const { metadataByName } = index;
    const ownedRequirements: PackageRequirementTarget[] = [];
    const ownedAliases: TypeScriptAliasTarget[] = [];
    for (const metadata of metadataByName.values()) {
      for (const alias of metadata.typeScriptAliases ?? []) {
        ownedAliases.push({
          alias: alias.alias,
          cwd: alias.cwd === "." ? "." : yield* relativeFile(alias.cwd),
        });
      }
      for (const requirement of metadata.packages ?? []) {
        ownedRequirements.push({
          name: requirement.name,
          section: requirement.section,
          target: yield* manifestTarget(requirement.cwd),
        });
      }
      for (const dependency of metadata.providerDependencies ?? []) {
        ownedAliases.push({
          alias: providerAliases[dependency.slot],
          cwd:
            dependency.cwd === "." ? "." : yield* relativeFile(dependency.cwd),
        });
        ownedRequirements.push({
          name: providerAliases[dependency.slot],
          section: dependency.section,
          target: yield* manifestTarget(dependency.cwd),
        });
      }
    }
    const requirements: PackageRequirement[] = [];
    const aliases: TypeScriptAlias[] = [];
    for (const item of selectedItems) {
      const metadata = metadataByName.get(item.name);
      if (metadata) {
        yield* validateProviderRequirements(metadata, selection, index);
      }
      for (const alias of metadata?.typeScriptAliases ?? []) {
        aliases.push({
          alias: alias.alias,
          cwd: alias.cwd === "." ? "." : yield* relativeFile(alias.cwd),
          sourcePath: yield* relativeFile(alias.sourcePath),
        });
      }
      for (const requirement of metadata?.packages ?? []) {
        requirements.push({
          name: requirement.name,
          section: requirement.section,
          specifier: requirement.specifier,
          target: yield* manifestTarget(requirement.cwd),
        });
      }
      for (const dependency of metadata?.providerDependencies ?? []) {
        const reference = selection.providers[dependency.slot];
        const binding = reference
          ? index.metadataFor(reference)?.binding
          : undefined;
        if (!binding) {
          return yield* new InvalidComposition({
            message: `${metadata?.id} needs a ${dependency.slot} provider binding`,
          });
        }
        requirements.push({
          name: providerAliases[dependency.slot],
          section: dependency.section,
          specifier: binding.specifier,
          target: yield* manifestTarget(dependency.cwd),
        });
        if (binding.sourcePath) {
          aliases.push({
            alias: providerAliases[dependency.slot],
            cwd:
              dependency.cwd === "."
                ? "."
                : yield* relativeFile(dependency.cwd),
            sourcePath: yield* relativeFile(binding.sourcePath),
          });
        }
      }
    }
    const uniqueAliases = new Map<string, TypeScriptAlias>();
    for (const alias of aliases) {
      const key = `${alias.cwd}\0${alias.alias}`;
      const previous = uniqueAliases.get(key);
      if (previous && previous.sourcePath !== alias.sourcePath) {
        return yield* new InvalidComposition({
          message: `${alias.cwd} maps ${alias.alias} to both ${previous.sourcePath} and ${alias.sourcePath}`,
        });
      }
      uniqueAliases.set(key, alias);
    }
    return {
      aliases: [...uniqueAliases.values()],
      ownedAliases,
      ownedRequirements,
      requirements,
    };
  }
);

export function capabilityBindings(
  metadataByName: ReadonlyMap<string, typeof Metadata.Type>,
  selectedItems: readonly RegistryItem[]
) {
  const capabilities = new Map<string, Set<string>>();
  const required = new Set<string>();
  for (const item of selectedItems) {
    const metadata = metadataByName.get(item.name);
    if (!metadata) {
      continue;
    }
    for (const id of metadata.compatibility?.requiresCapabilities ?? []) {
      required.add(id);
    }
    for (const capability of metadata.compatibility?.provides ?? []) {
      const owners = capabilities.get(capability) ?? new Set<string>();
      owners.add(metadata.id);
      capabilities.set(capability, owners);
    }
  }
  return { capabilities, required };
}

const validateCompatibility = Effect.fn("Composition.validateCompatibility")(
  function* (
    metadataByName: ReadonlyMap<string, typeof Metadata.Type>,
    selectedItems: readonly RegistryItem[]
  ) {
    const selectedIds = new Set(
      selectedItems.map((item) => metadataByName.get(item.name)?.id)
    );
    const { capabilities } = capabilityBindings(metadataByName, selectedItems);
    for (const item of selectedItems) {
      const metadata = metadataByName.get(item.name);
      const missing = (metadata?.compatibility?.requires ?? []).filter(
        (id) => !selectedIds.has(id)
      );
      const conflicts = (metadata?.compatibility?.conflicts ?? []).filter(
        (id) => selectedIds.has(id)
      );
      for (const capability of metadata?.compatibility?.requiresCapabilities ??
        []) {
        const owners = capabilities.get(capability);
        if (!owners) {
          missing.push(capability);
        } else if (owners.size > 1) {
          conflicts.push(...owners);
        }
      }
      if (metadata && (missing.length || conflicts.length)) {
        return yield* new IncompatibleSelection({
          conflicts,
          missing,
          selection: metadata.id,
        });
      }
    }
  }
);

const resolveAssets = Effect.fn("Composition.resolveAssets")(function* (
  metadataByName: ReadonlyMap<string, typeof Metadata.Type>,
  selected: ReadonlySet<string>
) {
  const assets: {
    readonly source: string;
    readonly target: string;
    readonly owner: string;
  }[] = [];
  const patches = new Map<string, string>();
  const patchVersions = new Map<string, string>();
  const ownedAssetTargets = new Set<string>();
  for (const [name, metadata] of metadataByName) {
    for (const asset of metadata.assets ?? []) {
      const target = yield* relativeFile(asset.target);
      ownedAssetTargets.add(target);
      if (selected.has(name)) {
        assets.push({
          owner: name,
          source: yield* relativeFile(asset.source),
          target,
        });
      }
    }
    if (selected.has(name)) {
      for (const patch of metadata.pnpmPatches ?? []) {
        const target = yield* relativeFile(patch.path);
        const previous = patches.get(patch.dependency);
        if (previous && previous !== target) {
          return yield* new InvalidComposition({
            message: `Conflicting patches for ${patch.dependency}: ${previous}, ${target}`,
          });
        }
        patches.set(patch.dependency, target);
      }
    }
  }
  const assetTargets = new Set(assets.map((asset) => asset.target));
  for (const [dependency, target] of patches) {
    const match =
      /^(?<name>(?:@[\w.~-]+\/)?[\w.~-]+)@(?<version>\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?)$/u.exec(
        dependency
      )?.groups;
    if (!match?.name || !match.version) {
      return yield* new InvalidComposition({
        message: `Patch ${target} requires an exact package version, got ${dependency}`,
      });
    }
    const previousVersion = patchVersions.get(match.name);
    if (previousVersion && previousVersion !== match.version) {
      return yield* new InvalidComposition({
        message: `Conflicting patch versions for ${match.name}: ${previousVersion} and ${match.version}`,
      });
    }
    patchVersions.set(match.name, match.version);
    if (!assetTargets.has(target)) {
      return yield* new InvalidComposition({
        message: `${dependency} references ${target}, which is not a selected asset`,
      });
    }
  }
  return { assets, ownedAssetTargets, patchVersions, patches };
});

export const registryIndex = Effect.fn("Composition.registryIndex")(function* (
  registry: RegistryCatalog,
  acquiredReferences: ReadonlyMap<string, string> = new Map()
) {
  const items = new Map(registry.items.map((item) => [item.name, item]));
  if (items.size !== registry.items.length) {
    return yield* new InvalidComposition({
      message: "Registry item names must be unique.",
    });
  }
  const references = new Map([
    ...registry.items.map((item) => [item.name, item.name] as const),
    ...acquiredReferences,
  ]);
  const repository =
    /^https:\/\/github\.com\/(?<repository>[^/]+\/[^/]+?)(?:\.git)?\/?$/u.exec(
      registry.homepage ?? ""
    )?.groups?.repository;
  if (repository) {
    for (const item of registry.items) {
      references.set(`${repository}/${item.name}`, item.name);
    }
  }
  const metadataByName = new Map<string, typeof Metadata.Type>();
  for (const item of registry.items) {
    if (item.meta?.nextHydra !== undefined) {
      const metadata = yield* decodeMetadata(item);
      if (metadata.kind !== "provider" && (metadata.slot || metadata.binding)) {
        return yield* new InvalidComposition({
          message: `${metadata.id}: only providers may declare a slot or binding`,
        });
      }
      if (
        metadata.kind === "provider" &&
        (!metadata.slot || !metadata.binding)
      ) {
        return yield* new InvalidComposition({
          message: `${metadata.id}: a provider requires both a slot and binding`,
        });
      }
      for (const requirement of metadata.packages ?? []) {
        if (
          Object.values(providerAliases).some(
            (alias) => alias === requirement.name
          )
        ) {
          return yield* new InvalidComposition({
            message: `${requirement.name} must be declared through providerDependencies`,
          });
        }
      }
      if (
        references.has(metadata.id) &&
        references.get(metadata.id) !== item.name
      ) {
        return yield* new InvalidComposition({
          message: `Duplicate selection ID: ${metadata.id}`,
        });
      }
      references.set(metadata.id, item.name);
      metadataByName.set(item.name, metadata);
      if (
        metadata.providerSlots &&
        metadata.kind !== "package" &&
        metadata.kind !== "recipe"
      ) {
        return yield* new InvalidComposition({
          message: `${metadata.id} must be a package or recipe to declare provider requirements`,
        });
      }
    }
  }
  const metadataFor = (reference: string) =>
    metadataByName.get(references.get(reference) ?? "");
  return {
    items,
    metadataByName,
    metadataFor,
    namespace: registry.name,
    references,
  };
});

export const selectedConditionalDependencies = (
  metadata: typeof Metadata.Type | undefined,
  selection: Selection,
  selectedAddOnIds: ReadonlySet<string> = new Set(selection.addOns),
  selectedProviderIds: ReadonlySet<string> = new Set(),
  selectedRecipeIds: ReadonlySet<string> = new Set()
) =>
  (metadata?.conditionalDependencies ?? []).flatMap((dependency) =>
    (dependency.recipeIds ?? []).every((id) => selectedRecipeIds.has(id)) &&
    Object.entries(dependency.recipeChoices ?? {}).every(([group, value]) =>
      recipeValues(selection.recipes, group)?.includes(value)
    ) &&
    (dependency.addOnIds ?? []).every((id) => selectedAddOnIds.has(id)) &&
    dependency.providers.every(
      (slot) => selection.providers[slot] !== undefined
    ) &&
    !(dependency.excludeProviders ?? []).some(
      (slot) => selection.providers[slot] !== undefined
    ) &&
    (dependency.providerIds ?? []).every((id) => selectedProviderIds.has(id)) &&
    !(dependency.excludeAddOns ?? []).some((id) => selectedAddOnIds.has(id))
      ? dependency.items
      : []
  );

/** Recompute reachability with a consistent snapshot of the conditions per pass.
 * A transitive add-on may remove a default, including every group it owned. */
export const selectionInputs = Effect.fn("Composition.selectionInputs")(
  function* (index: RegistryIndex, request: Selection) {
    const selection = resolveSelection(index, request);
    const roots = [
      "app-web",
      ...Object.values(selection.providers),
      ...selection.addOns,
    ];
    const idFor = (reference: string) =>
      index.metadataFor(reference)?.id ?? reference;
    const providers = new Set(Object.values(selection.providers).map(idFor));
    const explicit = selection.addOns.map(idFor);
    let state = { addOns: new Set(explicit), recipes: new Set<string>() };
    const history: (typeof state)[] = [];
    while (true) {
      const next = { addOns: new Set(explicit), recipes: new Set<string>() };
      const declarations: RecipeGroup[] = [];
      const unresolved = new Set<string>();
      const seen = new Set<string>();
      const pending = [...roots];
      while (pending.length) {
        const reference = pending.pop();
        if (reference === undefined) {
          break;
        }
        const name = index.references.get(reference);
        if (name === undefined) {
          unresolved.add(reference);
          continue;
        }
        if (seen.has(name)) {
          continue;
        }
        seen.add(name);
        const metadata = index.metadataByName.get(name);
        if (metadata?.kind === "add-on") {
          next.addOns.add(metadata.id);
        }
        for (const group of metadata?.recipeGroups ?? []) {
          declarations.push(group);
          const values = recipeValues(selection.recipes, group.id);
          for (const choice of group.choices) {
            if (values?.includes(choice.value)) {
              next.recipes.add(idFor(choice.recipe));
              pending.push(choice.recipe);
            }
          }
        }
        pending.push(
          ...(index.items.get(name)?.registryDependencies ?? []),
          ...selectedConditionalDependencies(
            metadata,
            selection,
            state.addOns,
            providers,
            state.recipes
          )
        );
      }
      if (!Equal.equals(state, next)) {
        if (history.some((previous) => Equal.equals(previous, next))) {
          return yield* new InvalidComposition({
            message:
              "Conditional registry dependencies do not converge. Check add-on exclusions and recipe conditions.",
          });
        }
        history.push(state);
        state = next;
        continue;
      }
      const groups = new Map<string, RecipeGroup>();
      for (const group of declarations) {
        const previous = groups.get(group.id);
        if (previous && !equalGroups(previous, group)) {
          return yield* new InvalidComposition({
            message: `Conflicting recipe group declarations: ${group.id}`,
          });
        }
        if (
          group.min > group.max ||
          group.min > group.choices.length ||
          new Set(group.choices.map((choice) => choice.value)).size !==
            group.choices.length
        ) {
          return yield* new InvalidComposition({
            message: `Invalid recipe group: ${group.id}`,
          });
        }
        groups.set(group.id, group);
      }
      const ordered = EffectArray.sort(
        groups.values(),
        Order.combine(
          Order.mapInput(Order.Number, (group: RecipeGroup) => group.order),
          Order.mapInput(Order.String, (group: RecipeGroup) => group.id)
        )
      );
      return { groups: ordered, ...state, providers, selection, unresolved };
    }
  }
);

export const selectedRecipeGroups = (
  index: RegistryIndex,
  request: Selection
) =>
  selectionInputs(index, request).pipe(Effect.map((inputs) => inputs.groups));

export const recipeReferences = Effect.fn("Composition.recipeReferences")(
  function* (
    groups: readonly RecipeGroup[],
    selection: Selection,
    incomplete = false
  ) {
    for (const id of Object.keys(selection.recipes ?? {})) {
      if (!groups.some((group) => group.id === id)) {
        return yield* new InvalidComposition({
          code: "UNKNOWN_RECIPE_GROUP",
          details: { available: groups.map((group) => group.id), group: id },
          message: `Unknown recipe group: ${id}`,
        });
      }
    }
    const references: string[] = [];
    for (const group of groups) {
      const values = recipeValues(selection.recipes, group.id) ?? [];
      if (
        (incomplete === false && values.length < group.min) ||
        values.length > group.max ||
        new Set(values).size !== values.length
      ) {
        return yield* new InvalidComposition({
          code: "RECIPE_CARDINALITY",
          details: {
            available: group.choices.map((choice) => choice.value),
            group: group.id,
            max: group.max,
            min: group.min,
            requested: values,
          },
          message: `${group.title}: select ${group.min === group.max ? `exactly ${group.min}` : `${group.min} to ${group.max}`} recipe(s) for ${group.id}. Available: ${group.choices.map((choice) => choice.value).join(", ")}`,
        });
      }
      for (const value of values) {
        const choice = group.choices.find(
          (candidate) => candidate.value === value
        );
        if (!choice) {
          return yield* new InvalidComposition({
            code: "UNKNOWN_RECIPE_CHOICE",
            details: {
              available: group.choices.map((candidate) => candidate.value),
              group: group.id,
              requested: value,
            },
            message: `Unknown recipe choice ${group.id}=${value}. Available: ${group.choices.map((candidate) => candidate.value).join(", ")}`,
          });
        }
        references.push(choice.recipe);
      }
    }
    return references;
  }
);

export const selectionGraph = Effect.fn("Composition.selectionGraph")(
  function* (index: RegistryIndex, request: Selection, incomplete = false) {
    const { items, metadataByName, references } = index;
    const {
      selection,
      groups,
      addOns: selectedAddOnIds,
      recipes: selectedRecipeIds,
      providers: selectedProviderIds,
    } = yield* selectionInputs(index, request);
    const recipes = yield* recipeReferences(groups, selection, incomplete);
    for (const reference of recipes) {
      const kind = index.metadataFor(reference)?.kind;
      if (kind !== "recipe" && kind !== "package") {
        return yield* new InvalidComposition({
          message: `${reference} is not a composition recipe or package`,
        });
      }
    }
    for (const [slot, reference] of Object.entries(selection.providers)) {
      const metadata = index.metadataFor(reference);
      if (
        metadata?.kind !== "provider" ||
        metadata.slot !== slot ||
        !metadata.binding
      ) {
        return yield* new InvalidComposition({
          code: "UNKNOWN_PROVIDER",
          details: {
            available: [...metadataByName.values()]
              .filter((item) => item.kind === "provider" && item.slot === slot)
              .map((item) => item.id),
            requested: reference,
            slot,
          },
          message: `${reference} is not a ${slot} provider`,
        });
      }
    }
    for (const reference of selection.addOns) {
      const metadata = index.metadataFor(reference);
      if (metadata?.kind !== "add-on") {
        return yield* new InvalidComposition({
          code: "UNKNOWN_ADD_ON",
          details: {
            available: [...metadataByName.values()]
              .filter((item) => item.kind === "add-on")
              .map((item) => item.id),
            requested: reference,
          },
          message: `${reference} is not an add-on`,
        });
      }
    }
    if (!references.has("app-web")) {
      return yield* new InvalidComposition({
        message:
          "The source registry must include the shared app-web application",
      });
    }
    const pending = [
      "app-web",
      ...Object.values(selection.providers),
      ...selection.addOns,
      ...recipes,
    ];
    const selected = new Set<string>();
    const selectedItems: RegistryItem[] = [];
    while (pending.length > 0) {
      const reference = pending.pop();
      if (reference === undefined) {
        break;
      }
      const name = references.get(reference);
      if (!name) {
        return yield* new InvalidComposition({
          message: `Unknown registry selection: ${reference}`,
        });
      }
      if (selected.has(name)) {
        continue;
      }
      selected.add(name);
      const item = items.get(name);
      if (!item) {
        return yield* new InvalidComposition({
          message: `Missing registry item: ${name}`,
        });
      }
      selectedItems.push(item);
      pending.push(...(item.registryDependencies ?? []));
      const metadata = metadataByName.get(name);
      for (const recipeReference of selectedConditionalDependencies(
        metadata,
        selection,
        selectedAddOnIds,
        selectedProviderIds,
        selectedRecipeIds
      )) {
        const target = index.metadataFor(recipeReference);
        if (target?.kind !== "recipe" && target?.kind !== "package") {
          return yield* new InvalidComposition({
            message: `${recipeReference} must be a package or composition recipe`,
          });
        }
        pending.push(recipeReference);
      }
    }

    for (const group of groups) {
      if (
        incomplete === true &&
        recipeValues(selection.recipes, group.id) === undefined
      ) {
        continue;
      }
      const extra = group.choices.filter(
        (choice) =>
          selected.has(references.get(choice.recipe) ?? "") &&
          !recipeValues(selection.recipes, group.id)?.includes(choice.value)
      );
      if (extra.length > 0) {
        return yield* new InvalidComposition({
          message: `${group.title}: the selected recipes also install ${extra.map((choice) => choice.title).join(", ")}. Choose a compatible ${group.id} selection.`,
        });
      }
    }
    return { groups, selected, selectedItems, selection };
  }
);

export const resolveSelectionGraph = Effect.fn(
  "Composition.resolveSelectionGraph"
)(function* (
  index: RegistryIndex,
  graph: Effect.Success<ReturnType<typeof selectionGraph>>
) {
  const { metadataByName, references } = index;
  const { groups, selected, selectedItems, selection } = graph;
  yield* validateCompatibility(metadataByName, selectedItems);
  const bindings = yield* resolvePackageBindings(
    index,
    selectedItems,
    selection
  );
  const assets = yield* resolveAssets(metadataByName, selected);
  return {
    ...bindings,
    ...assets,
    hasCommerce: selection.providers.commerce !== undefined,
    recipeGroups: groups,
    references,
    selectedItems,
  };
});

const expandRegistryItems = (index: RegistryIndex, request: Selection) =>
  selectionGraph(index, request).pipe(
    Effect.flatMap((graph) => resolveSelectionGraph(index, graph))
  );

function* possibleAnswers(
  group: RecipeGroup,
  start = 0,
  values: string[] = []
): Generator<string[]> {
  if (values.length >= group.min) {
    yield values;
  }
  if (values.length < group.max) {
    for (const [i, choice] of group.choices.entries()) {
      if (i >= start && !values.includes(choice.value)) {
        yield* possibleAnswers(group, i + 1, [...values, choice.value]);
      }
    }
  }
}

// A pending recipe can supply a missing requirement. Prove that a compatible
// answer exists without adding that hypothetical choice to the user's graph.
export function inspectSelectionGraph(
  index: RegistryIndex,
  graph: Effect.Success<ReturnType<typeof selectionGraph>>
): Effect.Effect<void, Effect.Error<ReturnType<typeof resolveSelectionGraph>>> {
  return Effect.gen(function* () {
    const result = yield* resolveSelectionGraph(index, graph).pipe(
      Effect.result
    );
    if (Result.isSuccess(result)) {
      return;
    }
    const error = result.failure;
    if (error instanceof IncompatibleSelection && !error.conflicts.length) {
      const { selection } = graph;
      const pending = graph.groups.find(
        (group) =>
          group.min > 0 &&
          recipeValues(selection.recipes, group.id) === undefined
      );
      if (pending) {
        for (const values of possibleAnswers(pending)) {
          const answer = {
            ...selection,
            recipes: { ...selection.recipes, [pending.id]: values },
          };
          const possible = yield* selectionGraph(index, answer, true).pipe(
            Effect.flatMap((candidate) =>
              inspectSelectionGraph(index, candidate)
            ),
            Effect.result
          );
          if (Result.isSuccess(possible)) {
            return;
          }
        }
      }
    }
    return yield* error;
  });
}

const inspectCandidate = (index: RegistryIndex, request: Selection) =>
  selectionGraph(index, request, true).pipe(
    Effect.flatMap((graph) => inspectSelectionGraph(index, graph))
  );

/** Validate a complete selection before any workspace files are materialized. */
export const selectRegistryItems = (
  registry: RegistryCatalog,
  request: Selection,
  references: ReadonlyMap<string, string> = new Map()
) =>
  registryIndex(registry, references).pipe(
    Effect.flatMap((index) => expandRegistryItems(index, request))
  );

/** Inspect a prompt candidate while permitting unanswered recipe groups. */
export const inspectRegistryItems = (
  registry: RegistryCatalog,
  request: Selection,
  references: ReadonlyMap<string, string> = new Map()
) =>
  registryIndex(registry, references).pipe(
    Effect.flatMap((index) => inspectCandidate(index, request))
  );

/** Evaluate prompt choices with the same graph rules as full composition. */
const indexedChoiceGroups = Effect.fn("Composition.recipeChoiceGroups")(
  function* (index: RegistryIndex, selection: Selection) {
    const groups = yield* selectedRecipeGroups(index, selection);
    yield* recipeReferences(groups, selection, true);
    return yield* Effect.all(
      groups.map((group) =>
        Effect.gen(function* () {
          const choices = yield* Effect.all(
            group.choices.map((choice) =>
              Effect.gen(function* () {
                let disabledReason: string | undefined;
                for (const values of possibleAnswers(group, 0, [
                  choice.value,
                ])) {
                  const candidate = {
                    ...selection,
                    recipes: { ...selection.recipes, [group.id]: values },
                  };
                  const outcome = yield* inspectCandidate(
                    index,
                    candidate
                  ).pipe(Effect.result);
                  if (Result.isSuccess(outcome)) {
                    return { ...choice, disabledReason: undefined };
                  }
                  disabledReason ??= outcome.failure.message;
                }
                return { ...choice, disabledReason };
              })
            )
          );
          return { ...group, choices };
        })
      )
    );
  }
);

export const recipeChoiceGroups = (
  registry: RegistryCatalog,
  selection: Selection,
  references: ReadonlyMap<string, string> = new Map()
) =>
  registryIndex(registry, references).pipe(
    Effect.flatMap((index) => indexedChoiceGroups(index, selection))
  );

export type RecipeQuestion = Effect.Success<
  ReturnType<typeof recipeChoiceGroups>
>[number];

export const nextRecipeQuestion = (
  groups: readonly RecipeQuestion[],
  selection: Selection
) =>
  groups.find(
    (group) => recipeValues(selection.recipes, group.id) === undefined
  );

export function automaticRecipeChoice(group: RecipeQuestion) {
  if (group.autoSelectSingle && group.min === 1 && group.max === 1) {
    const choices = group.choices.filter(
      (choice) => choice.disabledReason === undefined
    );
    if (choices.length === 1) {
      return choices[0];
    }
  }
}

/** Resolve only choices that creation would make without asking a question. */
export const automaticRecipeChoices = Effect.fn(
  "Composition.automaticRecipeChoices"
)(function* (index: RegistryIndex, initial: Selection) {
  const answers = new Map(Object.entries(initial.recipes ?? {}));
  const automatic: { group: string; value: string }[] = [];
  while (true) {
    const selection = { ...initial, recipes: Object.fromEntries(answers) };
    const groups = yield* indexedChoiceGroups(index, selection);
    const group = nextRecipeQuestion(groups, selection);
    const choice = group && automaticRecipeChoice(group);
    if (!group || !choice) {
      return { selection, groups, automatic };
    }
    automatic.push({ group: group.id, value: choice.value });
    answers.set(group.id, [choice.value]);
  }
});

/** An add-on can introduce a required group or change its sole compatible choice. */
export const addOnGraph = Effect.fn("Composition.addOnGraph")(function* (
  index: RegistryIndex,
  request: Selection,
  id: string
) {
  const candidate = {
    ...request,
    addOns: [...new Set([...request.addOns, id])],
  };
  const { selection, automatic } = yield* automaticRecipeChoices(
    index,
    candidate
  );
  const graph = yield* selectionGraph(index, selection, true);
  return { ...graph, automatic };
});

/** Resolve interactive choices against a single local registry, without filesystem access. */
export function createSelectionResolver(registry: RegistryCatalog) {
  const index = Effect.runSync(registryIndex(registry));
  return (request: Selection) => {
    const resolve = Effect.gen(function* () {
      const groups = yield* selectedRecipeGroups(index, request);
      const recipes = Object.fromEntries(
        groups.map(({ id, choices }) => [
          id,
          recipeValues(request.recipes, id) ?? [choices[0].value],
        ])
      );
      const selection = { ...request, recipes };
      const { selectedItems } = yield* expandRegistryItems(index, selection);
      return { items: selectedItems.map(({ name }) => name), selection };
    });
    const result = Effect.runSync(Effect.result(resolve));
    return Result.isSuccess(result) ? result.success : undefined;
  };
}
