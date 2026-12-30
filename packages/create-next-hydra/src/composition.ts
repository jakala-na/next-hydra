import { Context, Effect, FileSystem, Layer, Path, Schema } from "effect";
import type { PlatformError } from "effect";
import type { RegistryItem } from "shadcn/schema";

import {
  applicationIgnoreRules,
  applicationLintItem,
  applicationManifest,
  applicationWorkspace,
  normalizeApplicationName,
  readWorkspaceSettings,
} from "./baseline.ts";
import {
  isDemoAnnouncementSource,
  isMaintainerAnnouncementFile,
  removeDemoAnnouncement,
} from "./demo-announcement.ts";
import {
  demoArchitecturePackage,
  eraseDemoInstrumentation,
} from "./demo-instrumentation.ts";
import { InvalidComposition, SourceChanged } from "./errors.ts";
import type {
  RegistryFailure,
  IncompatibleSelection,
  RegistryWorkerFailure,
  StagingRetained,
} from "./errors.ts";
import {
  eligiblePackageFile,
  isCodeFile,
  isEnvironmentFile,
} from "./file-policy.ts";
import { collectFiles, relativeFile, writeFile } from "./files.ts";
import { formatSource } from "./formatting.ts";
import { scopeApplicationHosts } from "./hosting.ts";
import { initialLocalization, localizationPath } from "./localization.ts";
import type { FileOrigin, PreparedWorkspace, Selection } from "./model.ts";
import { packageCatalog } from "./package-catalog.ts";
import { completePackages } from "./packages.ts";
import type { RegistryInspection } from "./registry.ts";
import { acquireRegistry, registryInstructions } from "./registry.ts";
import { selectRegistryItems } from "./selection.ts";
import { Shadcn } from "./shadcn.ts";
import { SourceInventory } from "./source-inventory.ts";
import { withStaging } from "./staging.ts";
import { applicationTasks } from "./tasks.ts";
import {
  readTemplateDefinitions,
  isLiteralSlot,
  orderBindings,
  renderTemplate,
} from "./templates.ts";
import type { Binding } from "./templates.ts";
import { applyTypeScriptAliases } from "./typescript-paths.ts";
import type { WorkspaceSource } from "./workspace-sources.ts";

export interface PreparationRequest {
  readonly inspection?: RegistryInspection;
  readonly demoArchitecture?: boolean;
  readonly customerWorkspace?: boolean;
  readonly initializeLocalization?: boolean;
  readonly source: WorkspaceSource;
  readonly selection: Selection;
  readonly name: string;
  readonly port?: number;
}
export type PreparationError =
  | InvalidComposition
  | IncompatibleSelection
  | SourceChanged
  | RegistryFailure
  | RegistryWorkerFailure
  | StagingRetained
  | PlatformError.PlatformError
  | Schema.SchemaError;

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

export class Composition extends Context.Service<
  Composition,
  {
    readonly prepare: (
      request: PreparationRequest
    ) => Effect.Effect<PreparedWorkspace, PreparationError>;
  }
>()("create-next-hydra/Composition") {
  static readonly layer = Layer.effect(
    Composition,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const shadcn = yield* Shadcn;
      const inventory = yield* SourceInventory;
      const prepare = Effect.fn("Composition.prepare")(function* (
        request: PreparationRequest
      ) {
        const applicationName = normalizeApplicationName(request.name);
        const options = {
          cwd: request.source.root,
          registryFile: "registry.json",
        };
        const sourceRegistry =
          request.inspection?.sourceRegistry ??
          (yield* shadcn.loadRegistry(options));
        const acquired = yield* acquireRegistry(
          request.source.root,
          {
            registry: sourceRegistry,
            selection: request.selection,
          },
          request.inspection?.acquired
        ).pipe(
          Effect.provideService(Shadcn, shadcn),
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.provideService(Path.Path, path)
        );
        const { registry } = acquired;
        const {
          aliases,
          assets,
          ownedAssetTargets,
          ownedAliases,
          ownedRequirements,
          patches,
          patchVersions,
          references,
          requirements,
          selectedItems: resolvedItems,
          hasCommerce,
        } = yield* selectRegistryItems(
          registry,
          request.selection,
          acquired.references
        );

        const selectedItems = request.customerWorkspace
          ? resolvedItems.map((item) => ({
              ...item,
              files: item.files?.filter(
                (file) => !isMaintainerAnnouncementFile(file.target)
              ),
            }))
          : resolvedItems;

        const captures = new Map<
          string,
          { content: Uint8Array; mode: number }
        >();
        const capture = Effect.fn("Composition.capture")(function* (
          input: string
        ) {
          const relative = yield* relativeFile(input);
          const cached = captures.get(relative);
          if (cached) {
            return cached;
          }
          const absolute = path.join(request.source.root, relative);
          const stat = yield* fs.stat(absolute);
          const file = {
            content: yield* fs.readFile(absolute),
            mode: stat.mode % 0o1000,
          };
          captures.set(relative, file);
          return file;
        });
        const retained = Effect.fn("Composition.retained")(function* (
          input: string
        ) {
          const file = captures.get(yield* relativeFile(input));
          if (!file) {
            return yield* Effect.die(
              new Error(`Missing captured input: ${input}`)
            );
          }
          return file;
        });
        const rootManifest = yield* capture("package.json");
        const initialManifest = {
          ...rootManifest,
          content: yield* applicationManifest(
            rootManifest.content,
            applicationName,
            selectedItems.some((item) =>
              item.files?.some(
                (file) =>
                  file.target?.replace(/^~\//u, "") === "tests/e2e/package.json"
              )
            ),
            selectedItems.some((item) => item.name === applicationLintItem)
          ),
        };
        for (const item of selectedItems) {
          if (
            item.type !== "registry:item" ||
            item.css ||
            item.cssVars ||
            item.tailwind ||
            item.envVars
          ) {
            return yield* new InvalidComposition({
              message: `Registry directives outside exact-file installation are not implemented in this entrypoint: ${item.name}`,
            });
          }
        }
        const definitions = yield* readTemplateDefinitions(registry.items);
        const templates = selectedItems.flatMap((item) =>
          (definitions.get(item.name)?.templates ?? []).map((template) => ({
            ...template,
            owner: item.name,
          }))
        );
        const messageTemplates = templates.filter(
          (template) =>
            template.target.startsWith("packages/i18n/messages/") &&
            template.slots.messages === "json-object"
        );
        const bindings: Binding[] = [];
        for (const item of selectedItems) {
          const definition = definitions.get(item.name);
          for (const binding of definition?.slotBindings ?? []) {
            bindings.push({ ...binding, owner: item.name });
          }
          if (!definition?.messageDirectory) {
            continue;
          }
          if (!messageTemplates.length) {
            return yield* new InvalidComposition({
              message: `Message contribution ${item.name} requires i18n catalog templates.`,
            });
          }
          for (const template of messageTemplates) {
            bindings.push({
              export: "default",
              module: `${definition.messageDirectory}/${path.basename(template.target)}`,
              owner: item.name,
              slot: "messages",
              target: template.target,
            });
          }
        }
        const targets = new Map<
          string,
          { readonly mode: number; readonly origin: FileOrigin }
        >();
        const selectedManifests = new Map<
          string,
          { content: Uint8Array; mode: number }
        >([["package.json", initialManifest]]);
        const artifactInputs = new Map<string, Map<string, string>>();
        const preparedTemplates: {
          readonly template: (typeof templates)[number];
          readonly bindings: readonly Binding[];
          readonly content: string;
          readonly mode: number;
        }[] = [];
        const selectedFileContents = new Map<string, Uint8Array>();
        const claim = (target: string, mode: number, origin: FileOrigin) =>
          Effect.gen(function* () {
            const relative = yield* relativeFile(target);
            if (isEnvironmentFile(relative)) {
              return yield* new InvalidComposition({
                message: `Composition cannot create runtime environment files: ${relative}. Keep examples as documentation; use provisioning or explicit local environment copying for values.`,
              });
            }
            if (targets.has(relative)) {
              return yield* new InvalidComposition({
                message: `Duplicate output target: ${relative}`,
              });
            }
            targets.set(relative, { mode, origin });
          });
        yield* claim("package.json", rootManifest.mode, {
          kind: "policy",
          policy: "application-manifest",
          sources: ["package.json", "registry.json"],
        });
        const claimItemFiles = Effect.fn("Composition.claimItemFiles")(
          function* (item: (typeof selectedItems)[number]) {
            const remote = acquired.external.has(item.name);
            const inputs = new Map<string, string>();
            if (remote) {
              artifactInputs.set(item.name, inputs);
            }

            for (const file of item.files ?? []) {
              if (remote) {
                const { content } = file;
                if (content === undefined) {
                  return yield* new InvalidComposition({
                    message: `Published artifact has no file content: ${item.name}/${file.path}`,
                  });
                }
                if (
                  file.type === "registry:item" &&
                  file.target === undefined
                ) {
                  const source = yield* relativeFile(file.path);
                  if (inputs.has(source)) {
                    return yield* new InvalidComposition({
                      message: `Duplicate bundled input: ${item.name}/${source}`,
                    });
                  }
                  inputs.set(source, content);
                  continue;
                }
              }
              if (
                !file.target ||
                !["registry:file", "registry:page"].includes(file.type)
              ) {
                return yield* new InvalidComposition({
                  message: `Registry file needs an exact target: ${file.path}`,
                });
              }
              const captured = remote
                ? {
                    content: new TextEncoder().encode(file.content),
                    mode: 0o644,
                  }
                : yield* capture(file.path);
              yield* claim(
                file.target,
                captured.mode,
                remote
                  ? { kind: "registry", owner: item.name }
                  : {
                      kind: "source",
                      owner: item.name,
                      source: yield* relativeFile(file.path),
                    }
              );
              selectedFileContents.set(
                yield* relativeFile(file.target),
                captured.content
              );
              if (file.target.endsWith("/package.json")) {
                selectedManifests.set(
                  yield* relativeFile(file.target),
                  captured
                );
              }
            }
          }
        );
        const prepareTemplate = Effect.fn("Composition.prepareTemplate")(
          function* (template: (typeof templates)[number]) {
            const external = acquired.external.has(template.owner);
            const input = artifactInputs
              .get(template.owner)
              ?.get(template.source);
            if (external && input === undefined) {
              return yield* new InvalidComposition({
                message: `Published template ${template.owner} requires a bundled input: ${template.source}`,
              });
            }
            const source =
              input === undefined
                ? yield* capture(template.source).pipe(
                    Effect.map(({ content, mode }) => ({
                      content: new TextDecoder().decode(content),
                      mode,
                    }))
                  )
                : { content: input, mode: 0o644 };
            const templateBindings = bindings.filter(
              (binding) => binding.target === template.target
            );
            for (const binding of templateBindings) {
              if (!isLiteralSlot(template.slots[binding.slot])) {
                continue;
              }
              const definition = yield* relativeFile(binding.module);
              if (
                !artifactInputs.get(binding.owner)?.has(definition) &&
                !selectedFileContents.has(definition)
              ) {
                if (acquired.external.has(binding.owner)) {
                  return yield* new InvalidComposition({
                    message: `Published literal binding ${binding.owner} must reference a selected registry file or bundled input: ${definition}`,
                  });
                }
                yield* capture(definition);
              }
            }
            yield* claim(template.target, source.mode, {
              bindings: orderBindings(templateBindings),
              kind: "template",
              ...(external ? { external: true } : {}),
              owner: template.owner,
              source: template.source,
            });
            preparedTemplates.push({
              template,
              bindings: templateBindings,
              ...source,
            });
          }
        );
        for (const item of selectedItems) {
          yield* claimItemFiles(item);
        }
        for (const template of templates) {
          yield* prepareTemplate(template);
        }
        for (const asset of assets) {
          yield* claim(asset.target, (yield* capture(asset.source)).mode, {
            kind: "source",
            owner: asset.owner,
            source: asset.source,
          });
        }
        for (const binding of bindings) {
          if (
            !templates.some(
              (template) =>
                template.target === binding.target &&
                Object.hasOwn(template.slots, binding.slot)
            )
          ) {
            return yield* new InvalidComposition({
              message: `Missing template slot: ${binding.target}#${binding.slot}`,
            });
          }
        }
        const governed = new Set(ownedAssetTargets);
        for (const item of registry.items) {
          for (const template of definitions.get(item.name)?.templates ?? []) {
            governed.add(yield* relativeFile(template.target));
          }
          for (const file of item.files ?? []) {
            if (file.target) {
              governed.add(yield* relativeFile(file.target));
            }
          }
        }
        const sourceFiles = yield* inventory.list(request.source.root);
        const settings = yield* readWorkspaceSettings(
          (yield* capture("pnpm-workspace.yaml")).content
        );
        const catalog = packageCatalog(sourceFiles, settings.data.packages);
        const {
          baseline,
          directories: packageDirectories,
          manifests,
        } = yield* completePackages({
          capture,
          defaultCatalog: settings.data.catalog,
          files: sourceFiles,
          governed,
          omittedDependencies: request.demoArchitecture
            ? undefined
            : new Set([demoArchitecturePackage]),
          ownedRequirements,
          packageManifests: catalog.manifests,
          patchVersions,
          registryItems: selectedItems,
          requirements,
          selectedManifests,
          selectedTargets: new Set(targets.keys()),
        });
        for (const target of baseline) {
          yield* claim(target, (yield* retained(target)).mode, {
            kind: "source",
            owner: null,
            source: target,
          });
        }
        const workspaceSettings = applicationWorkspace(
          settings,
          new Set(targets.keys()),
          patches,
          patchVersions
        );
        yield* claim(
          "pnpm-workspace.yaml",
          (yield* retained("pnpm-workspace.yaml")).mode,
          {
            kind: "policy",
            policy: "workspace-settings",
            sources: ["pnpm-workspace.yaml", "registry.json"],
          }
        );
        yield* claim("turbo.json", 0o644, {
          kind: "policy",
          policy: "application-tasks",
          sources: [],
        });
        yield* claim(".gitignore", 0o644, {
          kind: "policy",
          policy: "application-ignore",
          sources: [],
        });
        const observedInventory = (files: readonly string[]) =>
          files.filter(
            (file) =>
              catalog.matchesManifest(file) ||
              packageDirectories.some(
                (directory) =>
                  file.startsWith(`${directory}/`) && eligiblePackageFile(file)
              )
          );

        /** Source files that changed since this composition read them. */
        const changedInputs = Effect.fn("Composition.changedInputs")(
          function* () {
            const changed: string[] = [];
            for (const [relative, captured] of captures) {
              const absolute = path.join(request.source.root, relative);
              const bytes = yield* fs.readFile(absolute);
              const stat = yield* fs.stat(absolute);
              if (
                stat.mode % 0o1000 !== captured.mode ||
                bytes.length !== captured.content.length ||
                bytes.some((byte, index) => byte !== captured.content[index])
              ) {
                changed.push(relative);
              }
            }
            if (
              (yield* encodeJson(yield* shadcn.loadRegistry(options))) !==
              (yield* encodeJson(sourceRegistry))
            ) {
              changed.push("registry.json");
            }
            for (const [file, content] of acquired.observed) {
              if ((yield* fs.readFileString(file)) !== content) {
                changed.push(file);
              }
            }
            const currentInventory = observedInventory(
              yield* inventory.list(request.source.root)
            );
            const capturedInventory = observedInventory(sourceFiles);
            if (
              currentInventory.length !== capturedInventory.length ||
              currentInventory.some(
                (file, index) => file !== capturedInventory[index]
              )
            ) {
              const before = new Set(capturedInventory);
              const after = new Set(currentInventory);
              changed.push(
                ...currentInventory.filter((file) => !before.has(file)),
                ...capturedInventory.filter((file) => !after.has(file))
              );
            }
            return changed;
          }
        );

        return yield* withStaging((staging) =>
          Effect.gen(function* () {
            for (const item of selectedItems) {
              if (acquired.external.has(item.name)) {
                continue;
              }
              for (const file of item.files ?? []) {
                yield* writeFile(staging.inputs, {
                  target: file.path,
                  ...(yield* retained(file.path)),
                });
              }
            }
            for (const target of baseline) {
              const file = yield* retained(target);
              yield* writeFile(staging.application, {
                target,
                ...file,
                content:
                  request.initializeLocalization && target === localizationPath
                    ? new TextEncoder().encode(
                        yield* formatSource(
                          target,
                          initialLocalization(
                            hasCommerce,
                            selectedItems.flatMap(
                              (item) =>
                                definitions.get(item.name)?.starterTenants ?? []
                            )
                          )
                        )
                      )
                    : file.content,
              });
            }
            yield* writeFile(staging.application, {
              ...(yield* retained("pnpm-workspace.yaml")),
              content: workspaceSettings,
              target: "pnpm-workspace.yaml",
            });
            yield* writeFile(staging.inputs, {
              content: new TextEncoder().encode(
                yield* encodeJson({
                  homepage: registry.homepage,
                  items: selectedItems,
                  name: registry.name,
                })
              ),
              mode: 0o600,
              target: "registry.json",
            });
            yield* writeFile(staging.application, {
              ...initialManifest,
              target: "package.json",
            });
            const artifacts: RegistryItem[] = [];
            for (const item of selectedItems) {
              artifacts.push(
                acquired.external.has(item.name)
                  ? item
                  : yield* shadcn.loadRegistryItem(item.name, {
                      cwd: staging.inputs,
                      registryFile: "registry.json",
                    })
              );
            }
            const artifactPaths = new Map(
              artifacts.map((item, index) => [
                item.name,
                path.join(staging.registry, `${index}.json`),
              ])
            );
            for (const [index, artifact] of artifacts.entries()) {
              const registryDependencies: string[] = [];
              for (const reference of artifact.registryDependencies ?? []) {
                const name = references.get(reference);
                const target = name ? artifactPaths.get(name) : undefined;
                if (!target) {
                  return yield* new InvalidComposition({
                    message: `Unresolved registry dependency: ${reference}`,
                  });
                }
                registryDependencies.push(target);
              }
              yield* writeFile(staging.registry, {
                content: new TextEncoder().encode(
                  yield* encodeJson({
                    ...artifact,
                    files: artifact.files?.filter(
                      (file) => file.target !== undefined
                    ),
                    dependencies: undefined,
                    devDependencies: undefined,
                    docs: undefined,
                    registryDependencies,
                  })
                ),
                mode: 0o600,
                target: `${index}.json`,
              });
            }
            if (artifacts.length) {
              yield* shadcn.install(staging, [...artifactPaths.values()]);
            }
            for (const [target, file] of manifests) {
              yield* writeFile(staging.application, { ...file, target });
            }
            for (const asset of assets) {
              yield* writeFile(staging.application, {
                ...(yield* retained(asset.source)),
                target: asset.target,
              });
            }
            for (const prepared of preparedTemplates) {
              const content = yield* renderTemplate(
                prepared.template,
                prepared.bindings,
                prepared.content,
                (input, owner) => {
                  const bundled = artifactInputs.get(owner)?.get(input);
                  if (bundled !== undefined) {
                    return Effect.succeed(bundled);
                  }

                  const selectedContent = selectedFileContents.get(input);
                  return selectedContent === undefined
                    ? retained(input).pipe(
                        Effect.map((file) =>
                          new TextDecoder().decode(file.content)
                        )
                      )
                    : Effect.succeed(new TextDecoder().decode(selectedContent));
                }
              );
              yield* writeFile(staging.application, {
                content: new TextEncoder().encode(content),
                mode: prepared.mode,
                target: prepared.template.target,
              });
            }
            yield* applyTypeScriptAliases(
              staging.application,
              aliases,
              ownedAliases
            );
            const files = yield* scopeApplicationHosts(
              yield* collectFiles(staging.application),
              applicationName,
              new Set(assets.map((asset) => asset.target)),
              request.port
            );
            const tasksSource = yield* encodeJson(
              yield* applicationTasks(files)
            );
            const tasks = yield* formatSource("turbo.json", tasksSource);
            files.push(
              {
                content: new TextEncoder().encode(tasks),
                mode: 0o644,
                target: "turbo.json",
              },
              {
                content: new TextEncoder().encode(applicationIgnoreRules),
                mode: 0o644,
                target: ".gitignore",
              }
            );
            const changed = yield* changedInputs();
            if (changed.length) {
              return yield* new SourceChanged({ paths: changed });
            }
            const output: PreparedWorkspace["files"][number][] = [];
            for (const file of files) {
              const claimed = targets.get(file.target);
              if (!claimed) {
                return yield* new InvalidComposition({
                  message: `Unplanned output target: ${file.target}`,
                });
              }
              if (
                request.customerWorkspace &&
                isDemoAnnouncementSource(file.target)
              ) {
                const text = new TextDecoder().decode(file.content);
                const cleaned = yield* Effect.try({
                  try: () => removeDemoAnnouncement(file.target, text),
                  catch: () =>
                    new InvalidComposition({
                      message: `Invalid demo content in ${file.target}`,
                    }),
                });
                const { origin } = claimed;
                if (
                  cleaned !== text &&
                  (origin.kind === "source" ||
                    origin.kind === "template" ||
                    origin.kind === "registry")
                ) {
                  output.push({
                    ...file,
                    ...claimed,
                    content: new TextEncoder().encode(
                      file.target.endsWith(".json")
                        ? yield* formatSource(file.target, cleaned)
                        : cleaned
                    ),
                    origin: {
                      ...origin,
                      transforms: ["remove-demo-announcement"],
                    },
                  });
                  continue;
                }
              }
              if (
                isCodeFile(file.target) &&
                !assets.some((asset) => asset.target === file.target)
              ) {
                const source = new TextDecoder().decode(file.content);
                const erased = yield* eraseDemoInstrumentation(
                  file.target,
                  source
                );
                if (!request.demoArchitecture && erased !== source) {
                  const { origin } = claimed;
                  if (
                    origin.kind !== "source" &&
                    origin.kind !== "template" &&
                    origin.kind !== "registry"
                  ) {
                    return yield* new InvalidComposition({
                      message: `Cannot transform policy output: ${file.target}`,
                    });
                  }
                  output.push({
                    ...file,
                    ...claimed,
                    content: new TextEncoder().encode(
                      yield* formatSource(file.target, erased)
                    ),
                    origin: {
                      ...origin,
                      transforms: ["remove-demo-architecture"],
                    },
                  });
                  continue;
                }
              }
              output.push({ ...file, ...claimed });
            }
            return {
              files: output,
              inputs: {
                excluded: [...governed],
                files: [
                  ...captures.keys(),
                  ...[...acquired.observed.keys()].map((file) =>
                    path
                      .relative(request.source.root, file)
                      .split(path.sep)
                      .join("/")
                  ),
                ],
                packagePatterns: catalog.patterns,
                packages: packageDirectories,
              },
              instructions: yield* registryInstructions(artifacts),
            };
          })
        ).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.provideService(Path.Path, path)
        );
      });
      return Composition.of({ prepare });
    })
  );
}
