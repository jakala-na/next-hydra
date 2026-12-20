import { Array as EffectArray, Effect, Order, Result, Schema } from "effect";
import type { RegistryItem } from "shadcn/schema";

import { IncompatibleSelection, InvalidComposition } from "./errors.ts";
import { relativeFile } from "./files.ts";
import type { Selection } from "./model.ts";
import type {
  PackageRequirement,
  PackageRequirementTarget,
} from "./packages.ts";
import { RecipeGroup, recipeValues } from "./recipe-groups.ts";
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
const officialReferences = {
  algolia: "next-hydra/search/algolia",
  clerk: "next-hydra/auth/clerk",
  commercetools: "next-hydra/commerce/commercetools",
  contentful: "next-hydra/cms/contentful",
  contentstack: "next-hydra/cms/contentstack",
  drupal: "next-hydra/cms/drupal",
  shopify: "next-hydra/commerce/shopify",
  workos: "next-hydra/auth/workos",
} as const;
const Metadata = Schema.Struct({
  legacyRecipeSelection: Schema.optionalKey(Schema.Boolean),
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
    })
  ),
  conditionalDependencies: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        providerIds: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
        excludeAddOns: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
        excludeProviders: Schema.optionalKey(Schema.Array(ProviderSlot)),
        recipeIds: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
        addOnIds: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
        legacy: Schema.optionalKey(Schema.Boolean),
        items: Schema.NonEmptyArray(Schema.NonEmptyString),
        providers: Schema.NonEmptyArray(ProviderSlot),
      })
    )
  ),
  deprecated: Schema.optionalKey(Schema.NonEmptyString),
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
export function providerFlags(
  metadataByName: ReadonlyMap<string, typeof Metadata.Type>,
  slot: keyof Selection["providers"]
) {
  return [...metadataByName.values()]
    .filter((item) => item.kind === "provider" && item.slot === slot)
    .map(({ id }) => {
      const alias = Object.entries(officialReferences).find(
        ([, reference]) => reference === id
      )?.[0];
      return `--${slot} ${alias ?? id}`;
    });
}

const validateProviderRequirements = Effect.fn(
  "Composition.validateProviderRequirements"
)(function* (
  metadata: typeof Metadata.Type,
  selection: Selection,
  metadataByName: ReadonlyMap<string, typeof Metadata.Type>
) {
  for (const slot of ["auth", "cms", "commerce", "search"] as const) {
    const requirement = metadata.providerSlots?.[slot];
    const present = selection.providers[slot] !== undefined;
    if (
      (requirement === "required" && !present) ||
      (requirement === "forbidden" && present)
    ) {
      const flags = providerFlags(metadataByName, slot);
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
        details: { selection: metadata.id, slot, requirement },
        recovery: [recovery],
        message: `${metadata.id} ${requirement === "required" ? "requires" : "forbids"} ${slot === "auth" ? "an" : "a"} ${slot} provider`,
      });
    }
  }
});

const resolvePackageBindings = Effect.fn("Composition.resolvePackageBindings")(
  function* (
    metadataByName: ReadonlyMap<string, typeof Metadata.Type>,
    references: ReadonlyMap<string, string>,
    selectedItems: readonly RegistryItem[],
    selection: Selection
  ) {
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
        yield* validateProviderRequirements(
          metadata,
          selection,
          metadataByName
        );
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
        const binding = metadataByName.get(
          references.get(reference ?? "") ?? ""
        )?.binding;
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

const validateCompatibility = Effect.fn("Composition.validateCompatibility")(
  function* (
    metadataByName: ReadonlyMap<string, typeof Metadata.Type>,
    selectedItems: readonly RegistryItem[]
  ) {
    const selectedIds = new Set(
      selectedItems.flatMap((item) => {
        const metadata = metadataByName.get(item.name);
        return metadata ? [metadata.id] : [];
      })
    );
    for (const item of selectedItems) {
      const metadata = metadataByName.get(item.name);
      const missing = (metadata?.compatibility?.requires ?? []).filter(
        (id) => !selectedIds.has(id)
      );
      const conflicts = (metadata?.compatibility?.conflicts ?? []).filter(
        (id) => selectedIds.has(id)
      );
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
  return { assets, ownedAssetTargets, patches, patchVersions };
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
      const metadata = yield* Schema.decodeUnknownEffect(Metadata)(
        item.meta.nextHydra,
        { onExcessProperty: "error" }
      ).pipe(
        Effect.mapError(
          () =>
            new InvalidComposition({
              message: `Unsupported or invalid selection metadata: ${item.name}`,
            })
        )
      );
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
  for (const [alias, id] of Object.entries(officialReferences)) {
    const name = references.get(id);
    if (name) {
      references.set(alias, name);
    }
  }
  return { items, metadataByName, references };
});

export const selectedConditionalDependencies = (
  metadata: typeof Metadata.Type | undefined,
  selection: Selection,
  selectedAddOnIds: ReadonlySet<string> = new Set(selection.addOns),
  selectedProviderIds: ReadonlySet<string> = new Set(),
  selectedRecipeIds: ReadonlySet<string> = new Set()
) =>
  (metadata?.conditionalDependencies ?? []).flatMap((dependency) =>
    (dependency.legacy !== true || selection.recipes === undefined) &&
    (dependency.recipeIds ?? []).every((id) => selectedRecipeIds.has(id)) &&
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

/** Read groups from the selected roots and their package/recipe dependencies. */
export const selectedRecipeGroups = Effect.fn(
  "Composition.selectedRecipeGroups"
)(function* (
  index: Effect.Success<ReturnType<typeof registryIndex>>,
  selection: Selection
) {
  const groups = new Map<string, RecipeGroup>();
  const seen = new Set<string>();
  const roots = [
    "app-web",
    ...Object.values(selection.providers),
    ...selection.addOns,
  ];
  const ids = (references: readonly string[]) =>
    new Set(
      references.map(
        (reference) =>
          index.metadataByName.get(index.references.get(reference) ?? "")?.id ??
          reference
      )
    );
  const addOns = ids(selection.addOns);
  const providers = ids(Object.values(selection.providers));
  let previousCount = -1;
  while (previousCount !== seen.size) {
    previousCount = seen.size;
    const pending = [...roots];
    const pass = new Set<string>();
    while (pending.length > 0) {
      const reference = pending.pop();
      const name =
        reference === undefined ? undefined : index.references.get(reference);
      if (name === undefined || pass.has(name)) {
        continue;
      }
      pass.add(name);
      seen.add(name);
      for (const group of index.metadataByName.get(name)?.recipeGroups ?? []) {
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
        pending.push(
          ...group.choices
            .filter((choice) =>
              recipeValues(selection.recipes, group.id)?.includes(choice.value)
            )
            .map((choice) => choice.recipe)
        );
      }
      pending.push(...(index.items.get(name)?.registryDependencies ?? []));
      const recipes = [...groups.values()].flatMap((group) =>
        group.choices
          .filter((choice) =>
            recipeValues(selection.recipes, group.id)?.includes(choice.value)
          )
          .map((choice) => choice.recipe)
      );
      pending.push(
        ...selectedConditionalDependencies(
          index.metadataByName.get(name),
          selection,
          addOns,
          providers,
          ids(recipes)
        )
      );
    }
  }
  return EffectArray.sort(
    groups.values(),
    Order.combine(
      Order.mapInput(Order.Number, (group: RecipeGroup) => group.order),
      Order.mapInput(Order.String, (group: RecipeGroup) => group.id)
    )
  );
});

export const recipeReferences = Effect.fn("Composition.recipeReferences")(
  function* (
    groups: readonly RecipeGroup[],
    selection: Selection,
    incomplete = false
  ) {
    if (selection.recipes === undefined) {
      return [];
    }
    for (const id of Object.keys(selection.recipes)) {
      if (!groups.some((group) => group.id === id)) {
        return yield* new InvalidComposition({
          code: "UNKNOWN_RECIPE_GROUP",
          details: { group: id, available: groups.map((group) => group.id) },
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
            group: group.id,
            min: group.min,
            max: group.max,
            requested: values,
            available: group.choices.map((choice) => choice.value),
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
              group: group.id,
              requested: value,
              available: group.choices.map((candidate) => candidate.value),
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

const expandRegistryItems = Effect.fn("Composition.selectRegistryItems")(
  function* (
    index: Effect.Success<ReturnType<typeof registryIndex>>,
    selection: Selection,
    incomplete = false
  ) {
    const { items, metadataByName, references } = index;
    const groups = yield* selectedRecipeGroups(
      { items, metadataByName, references },
      selection
    );
    const recipes = yield* recipeReferences(groups, selection, incomplete);
    const selectedRecipeIds = new Set(
      recipes.map(
        (reference) =>
          metadataByName.get(references.get(reference) ?? "")?.id ?? reference
      )
    );
    for (const reference of recipes) {
      const kind = metadataByName.get(references.get(reference) ?? "")?.kind;
      if (kind !== "recipe" && kind !== "package") {
        return yield* new InvalidComposition({
          message: `${reference} is not a composition recipe or package`,
        });
      }
    }
    const selectedAddOnIds = new Set(
      selection.addOns.map(
        (reference) =>
          metadataByName.get(references.get(reference) ?? "")?.id ?? reference
      )
    );
    const selectedProviderIds = new Set(
      Object.values(selection.providers).map(
        (reference) =>
          metadataByName.get(references.get(reference) ?? "")?.id ?? reference
      )
    );
    for (const [slot, reference] of Object.entries(selection.providers)) {
      const metadata = metadataByName.get(references.get(reference) ?? "");
      if (
        metadata?.kind !== "provider" ||
        metadata.slot !== slot ||
        !metadata.binding
      ) {
        return yield* new InvalidComposition({
          code: "UNKNOWN_PROVIDER",
          details: {
            slot,
            requested: reference,
            available: [...metadataByName.values()]
              .filter((item) => item.kind === "provider" && item.slot === slot)
              .map((item) => item.id),
          },
          message: `${reference} is not a ${slot} provider`,
        });
      }
    }
    for (const reference of selection.addOns) {
      const metadata = metadataByName.get(references.get(reference) ?? "");
      if (metadata?.kind !== "add-on") {
        return yield* new InvalidComposition({
          code: "UNKNOWN_ADD_ON",
          details: {
            requested: reference,
            available: [...metadataByName.values()]
              .filter((item) => item.kind === "add-on")
              .map((item) => item.id),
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
        const target = metadataByName.get(
          references.get(recipeReference) ?? ""
        );
        if (target?.kind !== "recipe" && target?.kind !== "package") {
          return yield* new InvalidComposition({
            message: `${recipeReference} must be a package or composition recipe`,
          });
        }
        pending.push(recipeReference);
      }
    }

    if (selection.recipes !== undefined) {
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
    }
    yield* validateCompatibility(metadataByName, selectedItems);
    const bindings = yield* resolvePackageBindings(
      metadataByName,
      references,
      selectedItems,
      selection
    );
    const assets = yield* resolveAssets(metadataByName, selected);
    return {
      ...bindings,
      ...assets,
      hasCommerce: selection.providers.commerce !== undefined,
      legacyRecipeSelection:
        selection.recipes === undefined && groups.length > 0,
      recipeGroups: groups,
      references,
      selectedItems,
    };
  }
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
    Effect.flatMap((index) => expandRegistryItems(index, request, true))
  );

/** Evaluate prompt choices with the same graph rules as full composition. */
export const recipeChoiceGroups = Effect.fn("Composition.recipeChoiceGroups")(
  function* (
    registry: RegistryCatalog,
    selection: Selection,
    references: ReadonlyMap<string, string> = new Map()
  ) {
    const index = yield* registryIndex(registry, references);
    const groups = yield* selectedRecipeGroups(index, selection);
    yield* recipeReferences(groups, selection, true);
    return yield* Effect.all(
      groups.map((group) =>
        Effect.gen(function* () {
          const choices = yield* Effect.all(
            group.choices.map((choice) =>
              Effect.gen(function* () {
                const candidate = {
                  ...selection,
                  recipes: { ...selection.recipes, [group.id]: [choice.value] },
                };
                const outcome = yield* inspectRegistryItems(
                  registry,
                  candidate,
                  references
                ).pipe(Effect.result);
                return Result.isSuccess(outcome)
                  ? { ...choice, disabledReason: undefined }
                  : { ...choice, disabledReason: outcome.failure.message };
              })
            )
          );
          return { ...group, choices };
        })
      )
    );
  }
);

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
      return { selection, items: selectedItems.map(({ name }) => name) };
    });
    const result = Effect.runSync(Effect.result(resolve));
    return Result.isSuccess(result) ? result.success : undefined;
  };
}
