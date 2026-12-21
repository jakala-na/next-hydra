import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";
import { loadRegistry } from "shadcn/registry";

import { selectRegistryItems } from "../src/selection.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const starterDataImport = /["']@repo\/commerce-data(?:\/[^"']*)?["']/u;

for (const commerce of ["shopify", "commercetools"] as const) {
  for (const purchasing of ["b2b", "b2c"] as const) {
    for (const starterData of [true, false]) {
      it.effect(
        `composes ${commerce} ${purchasing} ${starterData ? "with" : "without"} starter data`,
        () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const registry = yield* Effect.promise(
              async () =>
                await loadRegistry({ cwd: root, registryFile: "registry.json" })
            );
            const checkout = commerce === "shopify" ? "hosted" : "custom";
            const choices = {
              "commerce.checkout": [checkout],
              "commerce.purchasing": [purchasing],
            };
            const selected = yield* selectRegistryItems(registry, {
              addOns: starterData ? ["commerce-data"] : [],
              providers: { auth: "clerk", cms: "contentstack", commerce },
              recipes:
                purchasing === "b2b"
                  ? {
                      ...choices,
                      "administration.host": [
                        commerce === "shopify" ? "admin" : "merchant-center",
                      ],
                    }
                  : choices,
            });
            const names = new Set(
              selected.selectedItems.map((item) => item.name)
            );
            const targets = selected.selectedItems.flatMap((item) =>
              (item.files ?? []).flatMap((file) =>
                file.target === undefined ? [] : [file.target.slice(2)]
              )
            );
            const importers: string[] = [];
            for (const target of targets) {
              if (
                /\.tsx?$/u.test(target) &&
                (yield* fs.exists(`${root}${target}`)) &&
                starterDataImport.test(
                  yield* fs.readFileString(`${root}${target}`)
                )
              ) {
                importers.push(target);
              }
            }

            for (const name of [
              "commerce-data",
              `commerce-${commerce}-data`,
              `commerce-${purchasing}-data`,
            ]) {
              expect(names.has(name)).toBe(starterData);
            }
            expect(
              targets.some((target) =>
                target.startsWith("packages/commerce-data/")
              )
            ).toBe(starterData);
            expect(
              selected.requirements.some(
                (requirement) => requirement.name === "@repo/commerce-data"
              )
            ).toBe(starterData);
            if (!starterData) {
              expect(importers).toEqual([]);
            }
          }).pipe(Effect.provide(NodeServices.layer))
      );
    }
  }
}
