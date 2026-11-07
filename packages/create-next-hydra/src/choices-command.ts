import { Console, Effect, Result } from "effect";
import { Command, Flag } from "effect/cli";

import { cliDiagnostic } from "./cli-diagnostics.ts";
import type { SelectionRequest } from "./model.ts";
import type { RecipeGroup } from "./recipe-groups.ts";
import { acquireRegistry } from "./registry.ts";
import {
  selectionFlags,
  selectionRequestFromOptions,
  sourceFlags,
  sourceRequestFromOptions,
} from "./selection-options.ts";
import { promptProviders } from "./selection-prompts.ts";
import {
  inspectRegistryItems,
  recipeChoiceGroups,
  registryIndex,
  resolveSelection,
  selectRegistryItems,
} from "./selection.ts";
import type { RegistryCatalog } from "./shadcn.ts";
import { Workspaces } from "./workspaces.ts";

type Index = Effect.Success<ReturnType<typeof registryIndex>>;
const byId = <T extends { readonly id: string }>(values: readonly T[]): T[] =>
  // eslint-disable-next-line unicorn/no-array-sort -- Sort a fresh catalog copy; ES2022 target.
  [...values].sort((left, right) => left.id.localeCompare(right.id));

/** Discovery reads the same metadata and evaluates choices through composition. */
export const describeChoices = Effect.fn("CLI.describeChoices")(function* (
  registry: RegistryCatalog,
  request?: SelectionRequest,
  details = false,
  references: ReadonlyMap<string, string> = new Map()
) {
  const index: Index = yield* registryIndex(registry, references);
  const canonicalId = (reference: string) =>
    index.metadataByName.get(index.references.get(reference) ?? "")?.id ??
    reference;
  const groups = new Map<string, { group: RecipeGroup; owners: string[] }>();
  const nodes = [...index.metadataByName].map(([name, metadata]) => {
    for (const group of metadata.recipeGroups ?? []) {
      const key = `${group.id}:${JSON.stringify(group)}`;
      const previous = groups.get(key);
      if (previous) previous.owners.push(metadata.id);
      else groups.set(key, { group, owners: [metadata.id] });
    }
    const item = index.items.get(name)!;
    return {
      id: metadata.id,
      name,
      kind: metadata.kind,
      title: item.title ?? name,
      ...(item.description ? { description: item.description } : {}),
      ...(metadata.slot ? { slot: metadata.slot } : {}),
      ...(metadata.deprecated ? { deprecated: metadata.deprecated } : {}),
      ...(metadata.selections ? { selections: metadata.selections } : {}),
      ...(details
        ? {
            providerSlots: metadata.providerSlots ?? {},
            compatibility: metadata.compatibility ?? {},
            dependencies: item.registryDependencies ?? [],
            conditionalDependencies: metadata.conditionalDependencies ?? [],
          }
        : {}),
    };
  });
  const catalog = {
    providers: byId(nodes.filter((node) => node.kind === "provider")),
    presets: byId(nodes.filter((node) => node.kind === "preset")),
    addOns: byId(nodes.filter((node) => node.kind === "add-on")),
    recipeGroups: byId(
      [...groups.values()].map(({ group, owners }) => ({
        ...group,
        owners,
        choices: group.choices.map((choice) => {
          const metadata = index.metadataByName.get(
            index.references.get(choice.recipe) ?? ""
          );
          return {
            ...choice,
            ...(details
              ? {
                  compatibility: metadata?.compatibility ?? {},
                  providerSlots: metadata?.providerSlots ?? {},
                }
              : {}),
          };
        }),
      }))
    ),
    ...(details
      ? {
          nodes: byId(nodes),
          edges: [...index.metadataByName].flatMap(([name, metadata]) => [
            ...(index.items.get(name)?.registryDependencies ?? []).map(
              (to) => ({
                from: metadata.id,
                to: canonicalId(to),
                reference: to,
                kind: "dependency" as const,
              })
            ),
            ...(metadata.compatibility?.requires ?? []).map((to) => ({
              from: metadata.id,
              to: canonicalId(to),
              reference: to,
              kind: "requires" as const,
            })),
            ...(metadata.compatibility?.conflicts ?? []).map((to) => ({
              from: metadata.id,
              to: canonicalId(to),
              reference: to,
              kind: "conflicts" as const,
            })),
            ...(metadata.conditionalDependencies ?? []).flatMap((condition) =>
              condition.items.map((to) => ({
                from: metadata.id,
                to: canonicalId(to),
                reference: to,
                kind: "conditional" as const,
                when: condition,
              }))
            ),
          ]),
        }
      : {}),
  };
  if (!request) return { catalog };
  const selection = yield* resolveSelection(index, request);
  const recipeGroups = yield* recipeChoiceGroups(
    registry,
    selection,
    references
  );
  const validation = yield* selectRegistryItems(
    registry,
    selection,
    references
  ).pipe(Effect.result);
  const addOns = yield* Effect.all(
    catalog.addOns.map((addOn) =>
      Effect.gen(function* () {
        const candidate = {
          ...selection,
          addOns: [...new Set([...selection.addOns, addOn.id])],
        };
        const outcome = yield* inspectRegistryItems(
          registry,
          candidate,
          references
        ).pipe(Effect.result);
        return {
          id: addOn.id,
          compatible: Result.isSuccess(outcome),
          ...(Result.isFailure(outcome)
            ? { error: cliDiagnostic(outcome.failure) }
            : {}),
        };
      })
    )
  );
  return {
    catalog,
    context: {
      selection,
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
        : { valid: false as const, error: cliDiagnostic(validation.failure) },
    },
  };
});

export function renderChoices(
  report: Effect.Success<ReturnType<typeof describeChoices>>,
  details: boolean
) {
  const lines = ["Workspace choices", "Provider slots:"];
  for (const slot of ["cms", "commerce", "auth", "search"]) {
    const providers = report.catalog.providers.filter(
      (provider) => provider.slot === slot
    );
    lines.push(
      `  --${slot}: ${providers.map((provider) => `${provider.name} (${provider.id})`).join(", ")}`
    );
  }
  lines.push(
    "  Use --without <slot> to omit a slot when the selected graph permits it.",
    "Presets:"
  );
  for (const preset of report.catalog.presets)
    lines.push(`  --preset ${preset.name}: ${preset.title}`);
  lines.push("Recipe groups (active groups depend on the selected graph):");
  for (const group of report.catalog.recipeGroups) {
    lines.push(
      `  ${group.id}: ${group.min}..${group.max} choices${details ? `; declared by ${group.owners.join(", ")}` : ""}${group.autoSelectSingle ? "; auto-selects a sole compatible choice" : ""}`
    );
    for (const choice of group.choices)
      lines.push(
        `    --recipe ${group.id}=${choice.value}: ${choice.title}${details && choice.description ? ` — ${choice.description}` : ""}`
      );
  }
  lines.push("Add-ons:");
  for (const addOn of report.catalog.addOns)
    lines.push(
      `  --add-on ${addOn.name}: ${addOn.title}${addOn.deprecated ? ` (deprecated: ${addOn.deprecated})` : ""}${details && addOn.description ? ` — ${addOn.description}` : ""}`
    );
  if (report.context) {
    lines.push(
      "Evaluated selection:",
      JSON.stringify(report.context.selection),
      "Active recipe groups:"
    );
    for (const group of report.context.recipeGroups) {
      lines.push(`  ${group.id}: select ${group.min}..${group.max}`);
      for (const choice of group.choices)
        lines.push(
          `    ${choice.value}: ${choice.compatible ? "compatible with the current selection" : choice.disabledReason}`
        );
    }
    for (const addOn of report.context.addOns.filter(
      (addOn) => !addOn.compatible
    ))
      lines.push(`  ${addOn.id}: ${addOn.error?.message}`);
    lines.push(
      report.context.validation.valid
        ? "Selection is valid."
        : `Selection needs attention: ${report.context.validation.error.message}`
    );
  }
  if (details && "edges" in report.catalog) {
    lines.push("Graph edges:");
    for (const edge of report.catalog.edges ?? [])
      lines.push(
        `  ${edge.from} --${edge.kind}--> ${edge.to}${"when" in edge ? ` ${JSON.stringify(edge.when)}` : ""}`
      );
  }
  lines.push(
    "Use --json for structured metadata; --details includes requirements, conflicts and dependency edges.",
    "Pass provider/recipe/add-on flags to evaluate a candidate. Add --check to require a complete valid selection.",
    "Discovery does not write application files, install dependencies or provision services."
  );
  return lines.join("\n");
}

export const choicesCommand = (cwd: string) =>
  Command.make(
    "choices",
    {
      ...selectionFlags(),
      ...sourceFlags(),
      details: Flag.Boolean("details").pipe(Flag.withDefault(false)),
      json: Flag.Boolean("json").pipe(Flag.withDefault(false)),
      check: Flag.Boolean("check").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Require a complete valid selection without materializing files."
        )
      ),
    },
    (options) =>
      Effect.gen(function* () {
        const request = yield* selectionRequestFromOptions(options);
        const hasContext =
          "preset" in request ||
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
                    registry,
                    selection: request,
                    inspect: true,
                  })
                : undefined;
              const selectedRegistry = acquired?.registry ?? registry;
              if (options.check) {
                if (!("preset" in request))
                  yield* promptProviders(
                    selectedRegistry,
                    request.providers,
                    options.without,
                    false
                  );
                yield* selectRegistryItems(
                  selectedRegistry,
                  request,
                  acquired?.references
                );
              }
              const described = yield* describeChoices(
                selectedRegistry,
                hasContext ? request : undefined,
                options.details,
                acquired?.references
              );
              const report = {
                format: "workspace-choices",
                version: 1,
                source:
                  source.kind === "repository"
                    ? { kind: source.kind, commit: source.commit }
                    : { kind: source.kind },
                ...described,
              };
              yield* Console.log(
                options.json
                  ? JSON.stringify(report)
                  : renderChoices(described, options.details)
              );
            })
        );
      })
  ).pipe(
    Command.withDescription(
      "Discover providers, recipes, add-ons and their actual compatibility graph without installation."
    )
  );
