import { Console, Effect, Result } from "effect";
import { Command, Flag } from "effect/cli";

import {
  catalogCapabilities,
  selectedCapabilities,
} from "./catalog-capabilities.ts";
import { cliDiagnostic } from "./cli-diagnostics.ts";
import { IncompatibleSelection } from "./errors.ts";
import type { Selection } from "./model.ts";
import { recipeValues } from "./recipe-groups.ts";
import type { RecipeGroup } from "./recipe-groups.ts";
import { acquireRegistry, discoverRegistry } from "./registry.ts";
import { selectionName } from "./selection-names.ts";
import {
  selectionFlags,
  selectionRequestFromOptions,
  sourceFlags,
  sourceRequestFromOptions,
} from "./selection-options.ts";
import {
  inspectSelectionGraph,
  automaticRecipeChoices,
  addOnGraph,
  selectionGraph,
  registryIndex,
  selectRegistryItems,
} from "./selection.ts";
import type { decodeMetadata } from "./selection.ts";
import type { RegistryCatalog } from "./shadcn.ts";
import { Workspaces } from "./workspaces.ts";

type Index = Effect.Success<ReturnType<typeof registryIndex>>;
const byId = <T extends { readonly id: string }>(values: readonly T[]): T[] =>
  // eslint-disable-next-line unicorn/no-array-sort -- Sort a fresh catalog copy; ES2022 target.
  [...values].sort((left, right) => left.id.localeCompare(right.id));

/** Discovery reads the same metadata and evaluates choices through composition. */
export const describeCatalog = Effect.fn("CLI.describeCatalog")(function* (
  registry: RegistryCatalog,
  request?: Selection,
  details?: boolean,
  references: ReadonlyMap<string, string> = new Map(),
  graph?: boolean
) {
  const index: Index = yield* registryIndex(registry, references);
  const detailed = details === true || graph === true;
  const capabilities = detailed ? catalogCapabilities(index) : [];
  const visible = new Set(capabilities.map((capability) => capability.id));
  const detailsFor = (
    metadata?: Effect.Success<ReturnType<typeof decodeMetadata>>
  ) => {
    if (!detailed || !metadata) {
      return {};
    }
    const { provides, requiresCapabilities, ...rules } =
      metadata.compatibility ?? {};
    const supplies = provides?.filter((id) => visible.has(id));
    const requires = requiresCapabilities?.filter((id) => visible.has(id));
    const compatibility = graph
      ? metadata.compatibility
      : {
          ...rules,
          ...(supplies && supplies.length > 0 && { provides: supplies }),
          ...(requires &&
            requires.length > 0 && { requiresCapabilities: requires }),
        };
    return {
      ...(metadata.providerSlots && { providerSlots: metadata.providerSlots }),
      ...(compatibility &&
        Object.keys(compatibility).length > 0 && { compatibility }),
    };
  };
  const canonicalId = (reference: string) =>
    index.metadataFor(reference)?.id ??
    index.references.get(reference) ??
    reference;
  const groups = new Map<string, { group: RecipeGroup; owners: string[] }>();
  const nodes = [...index.metadataByName].flatMap(([name, metadata]) => {
    for (const group of metadata.recipeGroups ?? []) {
      const key = `${group.id}:${JSON.stringify(group)}`;
      const previous = groups.get(key);
      if (previous) {
        previous.owners.push(metadata.id);
      } else {
        groups.set(key, { group, owners: [metadata.id] });
      }
    }
    const item = index.items.get(name);
    if (!item) {
      return [];
    }
    return [
      {
        id: metadata.id,
        kind: metadata.kind,
        name,
        selectionName: selectionName(
          index,
          metadata.slot ?? metadata.kind,
          metadata.id
        ),
        title: item.title ?? name,
        ...(item.description ? { description: item.description } : {}),
        ...(metadata.slot ? { slot: metadata.slot } : {}),
        ...detailsFor(metadata),
        ...(graph
          ? {
              conditionalDependencies: metadata.conditionalDependencies ?? [],
              dependencies: item.registryDependencies ?? [],
            }
          : {}),
      },
    ];
  });
  const capabilityIds = new Set(
    graph
      ? [...index.metadataByName.values()].flatMap((metadata) => [
          ...(metadata.compatibility?.provides ?? []),
          ...(metadata.compatibility?.requiresCapabilities ?? []),
        ])
      : []
  );
  const catalog = {
    addOns: byId(nodes.filter((node) => node.kind === "add-on")),
    providers: byId(nodes.filter((node) => node.kind === "provider")),
    recipeGroups: byId(
      [...groups.values()].map(({ group, owners }) => ({
        ...group,
        owners,
        choices: group.choices.map((choice) => {
          const metadata = index.metadataFor(choice.recipe);
          return {
            ...choice,
            ...detailsFor(metadata),
          };
        }),
      }))
    ),
    ...(capabilities.length > 0 && { capabilities }),
    ...(graph
      ? {
          edges: [...index.items].flatMap(([name, item]) => {
            const metadata = index.metadataByName.get(name);
            return [
              ...(metadata?.recipeGroups ?? []).flatMap((group) =>
                group.choices.map((choice) => ({
                  from: metadata?.id ?? name,
                  to: canonicalId(choice.recipe),
                  reference: choice.recipe,
                  kind: "recipe-choice" as const,
                  group: group.id,
                  value: choice.value,
                }))
              ),
              ...(item.registryDependencies ?? []).map((to) => ({
                from: metadata?.id ?? name,
                to: canonicalId(to),
                reference: to,
                kind: "dependency" as const,
              })),
              ...(metadata?.compatibility?.requires ?? []).map((to) => ({
                from: metadata?.id ?? name,
                to: canonicalId(to),
                reference: to,
                kind: "requires" as const,
              })),
              ...(metadata?.compatibility?.requiresCapabilities ?? []).map(
                (to) => ({
                  from: metadata?.id ?? name,
                  to,
                  reference: to,
                  kind: "requires-capability" as const,
                })
              ),
              ...(metadata?.compatibility?.provides ?? []).map((to) => ({
                from: metadata?.id ?? name,
                to,
                reference: to,
                kind: "provides" as const,
              })),
              ...(metadata?.compatibility?.conflicts ?? []).map((to) => ({
                from: metadata?.id ?? name,
                to: canonicalId(to),
                reference: to,
                kind: "conflicts" as const,
              })),
              ...(metadata?.conditionalDependencies ?? []).flatMap(
                (condition) =>
                  condition.items.map((to) => ({
                    from: metadata?.id ?? name,
                    to: canonicalId(to),
                    reference: to,
                    kind: "conditional" as const,
                    when: condition,
                  }))
              ),
            ];
          }),
          nodes: byId([
            ...nodes,
            ...[...capabilityIds].map((id) => ({
              id,
              kind: "capability" as const,
              name: id,
              title: id,
              dependencies: [],
            })),
            ...[...index.items].flatMap(([name, item]) =>
              index.metadataByName.has(name)
                ? []
                : [
                    {
                      id: name,
                      name,
                      title: item.title ?? name,
                      kind: "item" as const,
                      dependencies: item.registryDependencies ?? [],
                    },
                  ]
            ),
          ]),
        }
      : {}),
  };
  if (!request) {
    return { catalog };
  }
  const {
    groups: recipeGroups,
    selection,
    automatic,
  } = yield* automaticRecipeChoices(index, request);
  const selected = detailed
    ? yield* selectionGraph(index, selection, true).pipe(Effect.result)
    : undefined;
  const bindings =
    selected && Result.isSuccess(selected)
      ? selectedCapabilities(index, selected.success, capabilities)
      : [];
  const validation = yield* selectRegistryItems(
    registry,
    selection,
    references
  ).pipe(Effect.result);
  const addOns = yield* Effect.all(
    catalog.addOns.map((addOn) =>
      Effect.gen(function* () {
        const candidateGraph = yield* addOnGraph(index, request, addOn.id).pipe(
          Effect.result
        );
        const outcome = yield* (
          Result.isSuccess(candidateGraph)
            ? inspectSelectionGraph(index, candidateGraph.success)
            : Effect.fail(candidateGraph.failure)
        ).pipe(Effect.result);
        const changes =
          detailed && Result.isSuccess(candidateGraph)
            ? selectedCapabilities(
                index,
                candidateGraph.success,
                capabilities,
                bindings
              )
            : [];
        const inferred = Result.isSuccess(candidateGraph)
          ? candidateGraph.success.automatic.filter(
              (choice) =>
                !automatic.some(
                  (existing) =>
                    existing.group === choice.group &&
                    existing.value === choice.value
                )
            )
          : [];
        const pendingGroups =
          Result.isSuccess(candidateGraph) && Result.isSuccess(outcome)
            ? candidateGraph.success.groups
                .filter(
                  (group) =>
                    group.min > 0 &&
                    recipeValues(
                      candidateGraph.success.selection.recipes,
                      group.id
                    ) === undefined &&
                    !recipeGroups.some((existing) => existing.id === group.id)
                )
                .map((group) => group.id)
            : [];
        const error = Result.isFailure(outcome) ? outcome.failure : undefined;
        const blocked =
          detailed &&
          error instanceof IncompatibleSelection &&
          !error.conflicts.length &&
          error.missing.every((id) => visible.has(id));
        return {
          compatible: Result.isSuccess(outcome),
          id: addOn.id,
          ...(pendingGroups.length > 0 && { pendingGroups }),
          ...(inferred.length > 0 && { automaticChoices: inferred }),
          ...(changes.length > 0 && { capabilities: changes }),
          ...(blocked && { blockedBy: error.missing }),
          ...(error && !blocked && { error: cliDiagnostic(error) }),
        };
      })
    )
  );
  return {
    catalog,
    context: {
      selection,
      ...(automatic.length > 0 && { automaticChoices: automatic }),
      ...(bindings.length > 0 && { capabilities: bindings }),
      recipeGroups: recipeGroups.map((group) => ({
        ...group,
        choices: group.choices.map((choice) => ({
          ...choice,
          compatible: choice.disabledReason === undefined,
        })),
      })),
      addOns,
      validation: Result.isSuccess(validation)
        ? { valid: true as const }
        : { error: cliDiagnostic(validation.failure), valid: false as const },
    },
  };
});

export function renderCatalog(
  report: Effect.Success<ReturnType<typeof describeCatalog>>,
  details: boolean
) {
  const lines = ["Workspace catalog", "Provider slots:"];
  for (const slot of ["cms", "commerce", "auth", "search"]) {
    const providers = report.catalog.providers.filter(
      (provider) => provider.slot === slot
    );
    lines.push(
      `  --${slot}: ${providers.map((provider) => `${provider.selectionName} (${provider.id})`).join(", ")}`
    );
  }
  lines.push(
    "  Use --without <slot> to omit a slot when the selected graph permits it.",
    "Recipe groups (active groups depend on the selected graph):"
  );
  for (const group of report.catalog.recipeGroups) {
    lines.push(
      `  ${group.id}: ${group.min}..${group.max} choices${details ? `; declared by ${group.owners.join(", ")}` : ""}${group.autoSelectSingle ? "; auto-selects a sole compatible choice" : ""}`
    );
    for (const choice of group.choices) {
      lines.push(
        `    --recipe ${group.id}=${choice.value}: ${choice.title}${details && choice.description ? ` — ${choice.description}` : ""}`
      );
    }
  }
  lines.push("Add-ons:");
  for (const addOn of report.catalog.addOns) {
    lines.push(
      `  --add-on ${addOn.selectionName}: ${addOn.title}${details && addOn.description ? ` — ${addOn.description}` : ""}`
    );
  }
  for (const capability of report.catalog.capabilities ?? []) {
    lines.push(
      `  ${capability.id} required by ${capability.requiredBy.join(", ") || "the application"}:`
    );
    for (const option of capability.options) {
      lines.push(
        `    ${option.when.join(" ") || "default"}${option.slots ? ` (requires ${option.slots.join(", ")})` : ""}${option.excludes ? ` (excludes ${option.excludes.join(", ")})` : ""} → ${option.recipe}${option.title === option.recipe ? "" : ` (${option.title})`}`
      );
    }
  }
  if (report.context) {
    for (const binding of report.context.capabilities ?? []) {
      lines.push(
        `  ${binding.id}: ${binding.status} ${binding.providedBy.join(", ")}`.trimEnd()
      );
    }
    lines.push(
      "Evaluated selection:",
      JSON.stringify(report.context.selection),
      "Active recipe groups:"
    );
    for (const group of report.context.recipeGroups) {
      lines.push(`  ${group.id}: select ${group.min}..${group.max}`);
      for (const choice of group.choices) {
        lines.push(
          `    ${choice.value}: ${choice.compatible ? "compatible with the current selection" : choice.disabledReason}`
        );
      }
    }
    for (const addOn of report.context.addOns) {
      if (addOn.pendingGroups) {
        lines.push(
          `  ${addOn.id} adds required choices in ${addOn.pendingGroups.join(", ")}`
        );
      }
      if (addOn.compatible) {
        continue;
      }
      if (addOn.error) {
        lines.push(`  ${addOn.id}: ${addOn.error.message}`);
      } else if (addOn.capabilities) {
        lines.push(`  ${addOn.id} needs ${addOn.blockedBy?.join(", ")}`);
      }
    }
    lines.push(
      report.context.validation.valid
        ? "Selection is valid."
        : `Selection needs attention: ${report.context.validation.error.message}`
    );
  }
  if (details && "edges" in report.catalog) {
    lines.push("Graph edges:");
    for (const edge of report.catalog.edges ?? []) {
      lines.push(
        `  ${edge.from} --${edge.kind}${edge.kind === "recipe-choice" ? ` ${edge.group}=${edge.value}` : ""}--> ${edge.to}${"when" in edge ? ` ${JSON.stringify(edge.when)}` : ""}`
      );
    }
  }
  lines.push(
    "Use --no-json for this summary, --details for requirements and capabilities, or --graph for internal dependencies.",
    "Pass provider/recipe/add-on flags to inspect options in context. Validate creation with create-next-hydra <directory> --dry-run.",
    "Discovery does not write application files, install dependencies or provision services."
  );
  return lines.join("\n");
}

export const catalogCommand = (cwd: string) =>
  Command.make(
    "catalog",
    {
      ...selectionFlags(),
      ...sourceFlags(),
      details: Flag.Boolean("details").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Include requirements, conflicts and capability choices."
        )
      ),
      graph: Flag.Boolean("graph").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Include details and the full internal dependency graph."
        )
      ),
      json: Flag.Boolean("json").pipe(
        Flag.withDefault(true),
        Flag.withDescription(
          "Print JSON by default; use --no-json for a terminal summary."
        )
      ),
    },
    (options) =>
      Effect.gen(function* () {
        const request = yield* selectionRequestFromOptions(options);
        const hasContext =
          Object.keys(request.providers).length > 0 ||
          request.addOns.length > 0 ||
          Object.keys(request.recipes ?? {}).length > 0 ||
          options.without.length > 0;
        const sourceRequest = yield* sourceRequestFromOptions(cwd, options);
        yield* (yield* Workspaces).withSource(
          sourceRequest,
          ({ source, registry }) =>
            Effect.gen(function* () {
              const acquired = hasContext
                ? yield* acquireRegistry(source.root, {
                    inspect: true,
                    registry,
                    registryConfigDirectory: cwd,
                    selection: request,
                  })
                : undefined;
              const { registry: selectedRegistry, unavailable } =
                yield* discoverRegistry(
                  cwd,
                  acquired?.registry ?? registry,
                  acquired?.references
                );
              const described = yield* describeCatalog(
                selectedRegistry,
                hasContext ? request : undefined,
                options.details,
                acquired?.references,
                options.graph
              );
              const report = {
                format: "workspace-catalog",
                source:
                  source.kind === "repository"
                    ? { kind: source.kind, commit: source.commit }
                    : { kind: source.kind },
                version: 1,
                ...(unavailable.length > 0 && {
                  unavailableRegistries: unavailable,
                }),
                ...described,
              };
              yield* Console.log(
                options.json
                  ? JSON.stringify(report)
                  : [
                      renderCatalog(
                        described,
                        options.details || options.graph
                      ),
                      ...unavailable.map(
                        (name) => `Registry index unavailable: @${name}`
                      ),
                    ].join("\n")
              );
            })
        );
      })
  ).pipe(
    Command.withDescription(
      "Describe the source catalog and contextual compatibility as JSON, without creating a workspace."
    )
  );
