import { Effect, FileSystem } from "effect";

import { readWorkspaceSettings } from "../../src/baseline.ts";
import { packageCatalog } from "../../src/package-catalog.ts";
import { completePackages } from "../../src/packages.ts";
import type { selectRegistryItems } from "../../src/selection.ts";
import type { RegistryCatalog } from "../../src/shadcn.ts";
import { SourceInventory } from "../../src/source-inventory.ts";

/** Exercise the same dependency reconciliation as materialization, including dev dependencies. */
export const sourcePackageClosure = (
  root: string,
  registry: RegistryCatalog,
  selected: Effect.Success<ReturnType<typeof selectRegistryItems>>
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const files = yield* (yield* SourceInventory).list(root);
    const {
      data: { packages: patterns },
    } = yield* readWorkspaceSettings(
      yield* fs.readFile(`${root}pnpm-workspace.yaml`)
    );
    const capture = (file: string) =>
      Effect.gen(function* () {
        return {
          content: yield* fs.readFile(root + file),
          mode: (yield* fs.stat(root + file)).mode,
        };
      });
    const selectedManifests = new Map<
      string,
      { content: Uint8Array; mode: number }
    >();
    for (const item of selected.selectedItems) {
      for (const file of item.files ?? []) {
        if (file.target?.endsWith("package.json")) {
          selectedManifests.set(
            file.target.slice(2),
            yield* capture(file.path)
          );
        }
      }
    }
    const completed = yield* completePackages({
      capture,
      files,
      governed: new Set(
        registry.items.flatMap((item) =>
          (item.files ?? []).map((file) =>
            (file.target ?? `~/${file.path}`).replace(/^~\//u, "")
          )
        )
      ),
      omittedDependencies: new Set(["@repo/demo-architecture"]),
      ownedRequirements: selected.ownedRequirements,
      packageManifests: packageCatalog(files, patterns).manifests,
      registryItems: selected.selectedItems,
      requirements: selected.requirements,
      selectedManifests,
    });
    const sources = new Map<string, string>();
    for (const file of completed.baseline) {
      if (/\.(?:[cm]?tsx?|json)$/u.test(file)) {
        sources.set(file, yield* fs.readFileString(root + file));
      }
    }
    for (const item of selected.selectedItems) {
      for (const file of item.files ?? []) {
        if (file.target && /\.(?:[cm]?tsx?|json)$/u.test(file.target)) {
          sources.set(
            file.target.slice(2),
            yield* fs.readFileString(root + file.path)
          );
        }
      }
    }
    for (const [target, file] of completed.manifests) {
      sources.set(target, new TextDecoder().decode(file.content));
    }
    const manifests: ReadonlyMap<
      string,
      { content: Uint8Array; mode: number }
    > = completed.manifests;
    return { manifests, sources };
  }).pipe(Effect.provide(SourceInventory.layer));
