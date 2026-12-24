import { Array as EffectArray, Order } from "effect";
import type { Effect } from "effect";

import { selectionName } from "./selection-names.ts";
import { capabilityBindings } from "./selection.ts";
import type { registryIndex, selectionGraph } from "./selection.ts";

type Index = Effect.Success<ReturnType<typeof registryIndex>>;
type Graph = Effect.Success<ReturnType<typeof selectionGraph>>;
interface Path {
  when: string[];
  slots: string[];
  excludes: string[];
}
const empty: Path = { excludes: [], slots: [], when: [] };
const recipeFlag = (group: string, value: string) =>
  `--recipe ${group}=${value}`;

// Trace declarations back to the public inputs that activate them. This is
// provenance only. The selected graph decides which implementations are live.
function publicPaths(index: Index) {
  const flags = new Map<string, string>();
  const recipeFlags = new Map<string, Set<string>>();
  const alternatives = (id: string) =>
    EffectArray.sort(recipeFlags.get(id) ?? [id], Order.String);
  const parents = new Map<string, { owner: string; condition: Path }[]>();
  for (const metadata of index.metadataByName.values()) {
    if (metadata.slot || metadata.kind === "add-on") {
      const slot = metadata.slot ?? metadata.kind;
      flags.set(
        metadata.id,
        `--${slot} ${selectionName(index, slot, metadata.id)}`
      );
    }
    for (const group of metadata.recipeGroups ?? []) {
      for (const choice of group.choices) {
        const id = index.metadataFor(choice.recipe)?.id;
        if (id) {
          const inputs = recipeFlags.get(id) ?? new Set<string>();
          inputs.add(recipeFlag(group.id, choice.value));
          recipeFlags.set(id, inputs);
        }
      }
    }
  }
  const flag = (id: string) => flags.get(id) ?? id;
  for (const [owner, item] of index.items) {
    const link = (reference: string, condition: Path) => {
      const name = index.references.get(reference) ?? reference;
      const edges = parents.get(name) ?? [];
      edges.push({ condition, owner });
      parents.set(name, edges);
    };
    for (const dependency of item.registryDependencies ?? []) {
      link(dependency, empty);
    }
    for (const rule of index.metadataByName.get(owner)
      ?.conditionalDependencies ?? []) {
      const condition = {
        excludes: (rule.excludeAddOns ?? []).map(flag),
        slots: [...rule.providers],
        when: [
          ...[...(rule.providerIds ?? []), ...(rule.addOnIds ?? [])].map(flag),
          ...Object.entries(rule.recipeChoices ?? {}).map(([group, value]) =>
            recipeFlag(group, value)
          ),
          ...(rule.excludeProviders ?? []).map((slot) => `--without ${slot}`),
        ],
      };
      // Each required recipe ID may be activated by several different flags.
      let paths = [condition.when];
      for (const id of rule.recipeIds ?? []) {
        paths = paths.flatMap((path) =>
          alternatives(id).map((input) => [...path, input])
        );
      }
      for (const reference of rule.items) {
        for (const when of paths) {
          link(reference, { ...condition, when });
        }
      }
    }
  }
  function paths(name: string, seen = new Set<string>()): Path[] {
    if (seen.has(name)) {
      return [];
    }
    if (name === "app-web") {
      return [empty];
    }
    const id = index.metadataByName.get(name)?.id ?? "";
    const input = flags.get(id);
    if (input) {
      return [{ ...empty, when: [input] }];
    }
    const direct = recipeFlags.has(id)
      ? alternatives(id).map((value) => ({ ...empty, when: [value] }))
      : [];
    const visited = new Set(seen).add(name);
    const inherited = (parents.get(name) ?? []).flatMap(
      ({ owner, condition }) =>
        paths(owner, visited).map((path) => ({
          excludes: [...path.excludes, ...condition.excludes],
          slots: [...path.slots, ...condition.slots],
          when: [...path.when, ...condition.when],
        }))
    );
    return [...direct, ...inherited];
  }
  return paths;
}

export function catalogCapabilities(index: Index) {
  const paths = publicPaths(index);
  const { required, capabilities } = capabilityBindings(index.metadataByName, [
    ...index.items.values(),
  ]);
  return [...required].flatMap((id) => {
    const consumers = [...index.metadataByName].flatMap(([name, metadata]) =>
      metadata.compatibility?.requiresCapabilities?.includes(id)
        ? paths(name)
        : []
    );
    if (!consumers.length) {
      return [];
    }
    const requiredBy = [...new Set(consumers.flatMap((path) => path.when))];
    const options = [...(capabilities.get(id) ?? [])].flatMap((recipe) =>
      paths(index.references.get(recipe) ?? "").map((path) => {
        const when = [...new Set(path.when)].filter(
          (input) =>
            !consumers.every((consumer) => consumer.when.includes(input))
        );
        const slots = [...new Set(path.slots)].filter(
          (slot) => !path.when.some((input) => input.startsWith(`--${slot} `))
        );
        return {
          recipe,
          title:
            index.items.get(index.references.get(recipe) ?? "")?.title ??
            recipe,
          when,
          ...(slots.length && { slots }),
          ...(path.excludes.length && { excludes: path.excludes }),
        };
      })
    );
    const unique = [
      ...new Map(
        options.map((option) => [JSON.stringify(option), option])
      ).values(),
    ];
    const bundled = unique.some(
      (option) => !option.when.length && !option.slots && !option.excludes
    );
    if (bundled && new Set(unique.map((option) => option.recipe)).size === 1) {
      return [];
    }
    return [{ id, options: unique, requiredBy }];
  });
}

export function selectedCapabilities(
  index: Index,
  graph: Graph,
  visible: readonly { id: string }[],
  existing: readonly { id: string; providedBy: readonly string[] }[] = []
) {
  const { required, capabilities } = capabilityBindings(
    index.metadataByName,
    graph.selectedItems
  );
  return [...required].flatMap((id) => {
    const providedBy = [...(capabilities.get(id) ?? [])];
    if (providedBy.length === 1 && !visible.some((entry) => entry.id === id)) {
      return [];
    }
    const previous = existing.find((entry) => entry.id === id);
    if (
      previous &&
      previous.providedBy.length === providedBy.length &&
      previous.providedBy.every((owner) => providedBy.includes(owner))
    ) {
      return [];
    }
    const status = ["missing", "filled"][providedBy.length] ?? "conflict";
    return [{ id, providedBy, status }];
  });
}
