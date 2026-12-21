import { isDeepStrictEqual } from "node:util";

import { Effect, FileSystem, Path, Result, Schema } from "effect";
import type { RegistryItem } from "shadcn/schema";

import { InvalidComposition } from "./errors.ts";
import { Selection } from "./model.ts";
import type { RegistryInstruction } from "./model.ts";
import {
  qualifiedSelection,
  resolveSelection,
  selectionReference,
} from "./selection-names.ts";
import {
  decodeMetadata,
  registryIndex,
  inspectRegistryItems,
  selectionInputs,
  recipeReferences,
} from "./selection.ts";
import { SetupInstructions } from "./setup-instructions.ts";
import { Shadcn } from "./shadcn.ts";
import type { PublisherCatalog, RegistryCatalog } from "./shadcn.ts";

export const registryInstructions = (items: readonly RegistryItem[]) =>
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
    return instructions;
  });

// Keep the acquired artifacts, not just their URLs. Inspection and installation
// must agree even when a remote registry changes during the operation.
export interface AcquiredRegistry {
  readonly registry: RegistryCatalog;
  readonly references: ReadonlyMap<string, string>;
  readonly external: ReadonlySet<string>;
  readonly observed: ReadonlyMap<string, string>;
  readonly registryConfigDirectory: string;
}

export interface RegistryInspection {
  readonly sourceRegistry: RegistryCatalog;
  readonly acquired: AcquiredRegistry;
}

/** Bare dependencies in a configured registry belong to the publisher. */
const scopeArtifact = Effect.fn("Registry.scopeArtifact")(function* (
  item: RegistryItem,
  namespace: string
) {
  const qualify = (name: string) =>
    /^[a-zA-Z0-9_.-]+$/u.test(name) && name !== "." && name !== ".."
      ? `@${namespace}/${name}`
      : name;
  const scoped = {
    ...item,
    name: `@${namespace}/${item.name}`,
    registryDependencies: item.registryDependencies?.map(qualify),
  };
  if (item.meta?.nextHydra === undefined) {
    return scoped;
  }
  const metadata = yield* decodeMetadata(item);
  if (!metadata.id.startsWith(`${namespace}/`)) {
    return yield* new InvalidComposition({
      message: `Registry @${namespace} cannot declare selection ID ${metadata.id}.`,
    });
  }
  return {
    ...scoped,
    meta: {
      ...item.meta,
      nextHydra: {
        ...metadata,
        ...(metadata.conditionalDependencies && {
          conditionalDependencies: metadata.conditionalDependencies.map(
            (rule) => ({
              ...rule,
              items: rule.items.map(qualify),
            })
          ),
        }),
        ...(metadata.recipeGroups && {
          recipeGroups: metadata.recipeGroups.map((group) => ({
            ...group,
            choices: group.choices.map((choice) => ({
              ...choice,
              recipe: qualify(choice.recipe),
            })),
          })),
        }),
      },
    },
  };
});

/** Discovery metadata never replaces an explicitly acquired artifact. */
export const discoverRegistry = Effect.fn("Registry.discover")(function* (
  cwd: string,
  source: RegistryCatalog,
  references: ReadonlyMap<string, string> = new Map(),
  cached?: readonly PublisherCatalog[]
) {
  const publishers = cached ?? (yield* (yield* Shadcn).publisherCatalogs(cwd));
  let registry = source;
  const unavailable: string[] = [];
  for (const { namespace, items } of publishers) {
    if (!items || namespace === source.name) {
      unavailable.push(namespace);
      continue;
    }
    const current = registry;
    const result = yield* Effect.gen(function* () {
      const scoped = yield* Effect.all(
        items.map((item) => scopeArtifact(item, namespace))
      );
      const names = new Set(current.items.map((item) => item.name));
      const candidate = {
        ...current,
        items: [
          ...current.items,
          ...scoped.filter((item) => !names.has(item.name)),
        ],
      };
      yield* registryIndex(candidate, references);
      return candidate;
    }).pipe(Effect.result);
    if (Result.isSuccess(result)) {
      registry = result.success;
    } else {
      unavailable.push(namespace);
    }
  }
  return { registry, unavailable, publishers };
});

export const acquireRegistry = Effect.fn("Registry.acquire")(function* (
  cwd: string,
  request: {
    readonly registry: RegistryCatalog;
    readonly selection: Selection;
    readonly inspect?: boolean;
    /** The folder whose ShadCN registry settings apply. Defaults to `cwd`. */
    readonly registryConfigDirectory?: string;
  },
  previous?: AcquiredRegistry
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const shadcn = yield* Shadcn;
  const initial = request.registry;
  const registry = {
    ...initial,
    items: [...(previous?.registry.items ?? initial.items)],
  };
  const references = new Map(previous?.references);
  const external = new Set(previous?.external);
  const observed = new Map(previous?.observed);
  const registryConfigDirectory =
    request.registryConfigDirectory ?? previous?.registryConfigDirectory ?? cwd;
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
        const namespace = /^@(?<namespace>[a-z][a-z0-9_-]*)\//u.exec(reference)
          ?.groups?.namespace;
        const isLocal = !namespace && (yield* fs.exists(local));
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
        const fetched = yield* shadcn.getRegistryItems(
          [resolved],
          registryConfigDirectory
        );
        const [artifact] = fetched;
        if (!artifact || fetched.length !== 1) {
          return yield* new InvalidComposition({
            message: "The registry did not return the requested artifact.",
          });
        }
        const item = namespace
          ? yield* scopeArtifact(artifact, namespace)
          : artifact;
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
  const input = yield* Schema.decodeEffect(Selection)(request.selection, {
    onExcessProperty: "error",
  });
  // Resolve public names before walking raw registry dependencies.
  const prepareRoot = Effect.fn("Registry.prepareRoot")(function* (
    slot: string,
    value: string
  ) {
    const qualified = qualifiedSelection(slot, value);
    if (!qualified) {
      const reference = selectionReference(currentIndex, slot, value);
      if (!/[/:]/u.test(value) && !currentIndex.references.has(reference)) {
        yield* inspectRegistryItems(
          registry,
          slot === "add-on"
            ? { addOns: [value], providers: {}, recipes: {} }
            : { addOns: [], providers: { [slot]: value }, recipes: {} },
          references
        );
      }
      return;
    }
    if (currentIndex.references.has(qualified.id)) {
      return;
    }
    const { namespace, id } = qualified;
    if (namespace === currentIndex.namespace) {
      return yield* new InvalidComposition({
        message: `Unknown selection: ${id}`,
      });
    }
    const remote = yield* acquire(`@${id}`);
    if (remote.index.metadataByName.get(remote.name)?.id !== id) {
      return yield* new InvalidComposition({
        message: `Registry @${namespace} did not return ${id}.`,
      });
    }
  });
  for (const [slot, value] of Object.entries(input.providers)) {
    yield* prepareRoot(slot, value);
  }
  for (const value of input.addOns) {
    yield* prepareRoot("add-on", value);
  }
  const selection = resolveSelection(currentIndex, input);
  const roots = [
    "app-web",
    ...Object.values(selection.providers),
    ...selection.addOns,
  ];
  const inspect = request.inspect === true;
  if (inspect) {
    // Prompts need the alternatives as well as the currently selected items.
    const queue = [
      ...roots,
      ...[...currentIndex.metadataByName].flatMap(([name, metadata]) =>
        metadata.kind === "add-on" ? [name] : []
      ),
    ];
    const seen = new Set<string>();
    while (queue.length) {
      const reference = queue.pop();
      if (reference === undefined) {
        break;
      }
      const { index, name } = yield* acquire(reference);
      if (seen.has(name)) {
        continue;
      }
      seen.add(name);
      const metadata = index.metadataByName.get(name);
      queue.push(
        ...(index.items.get(name)?.registryDependencies ?? []),
        ...(metadata?.recipeGroups ?? []).flatMap((group) =>
          group.choices.map((choice) => choice.recipe)
        ),
        ...(metadata?.conditionalDependencies ?? []).flatMap(
          (rule) => rule.items
        )
      );
    }
  } else {
    for (const root of roots) {
      yield* acquire(root);
    }
  }
  // Re-evaluate selection after fetching external declarations. Only fetch
  // dependencies reachable under the same conditions used by composition.
  while (true) {
    const { groups, unresolved } = yield* selectionInputs(
      currentIndex,
      selection
    );
    if (!unresolved.size) {
      yield* recipeReferences(groups, selection, inspect);
      break;
    }
    for (const reference of unresolved) {
      yield* acquire(reference);
    }
  }
  return {
    external,
    observed,
    references,
    registry,
    registryConfigDirectory,
  };
});
