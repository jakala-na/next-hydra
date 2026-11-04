import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Schema } from "effect";
import { loadRegistry } from "shadcn/registry";

import type { Selection } from "../src/model.ts";
import { selectRegistryItems } from "../src/selection.ts";
import { readTemplateDefinitions, renderTemplate } from "../src/templates.ts";
import { composedWebTypeErrors } from "./fixtures/composed-web-types.ts";
import { sourcePackageClosure } from "./fixtures/source-package-closure.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const decodeManifest = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      dependencies: Schema.optional(
        Schema.Record(Schema.String, Schema.String)
      ),
    })
  )
);
for (const auth of ["clerk", "workos"]) {
  const selections: Selection[] = ["commercetools", "shopify"].flatMap(
    (commerce) =>
      ["b2c", "b2b"].flatMap((flavor) =>
        (commerce === "commercetools" && flavor === "b2c"
          ? ["custom", "hosted"]
          : [commerce === "shopify" ? "hosted" : "custom"]
        ).flatMap((checkout) =>
          [false, true].map((workflow) => ({
            addOns: workflow ? ["commerce-order-workflow"] : [],
            providers: { auth, cms: "contentstack", commerce },
            recipes: {
              "commerce.checkout": [checkout],
              "commerce.purchasing": [flavor],
            },
          }))
        )
      )
  );
  if (auth === "clerk") {
    for (const flavor of ["b2c", "b2b"]) {
      for (const orders of [false, true]) {
        selections.push({
          addOns: [
            "commerce-commercetools-connect-proxy",
            ...(orders ? ["commerce-order-workflow"] : []),
          ],
          providers: { auth, cms: "contentstack", commerce: "commercetools" },
          recipes: {
            "commerce.checkout": ["custom"],
            "commerce.purchasing": [flavor],
          },
        });
      }
    }
  }
  for (const selection of selections) {
    it.effect(
      `checks optional order workflow in ${auth}/${selection.providers.commerce}/${selection.recipes?.["commerce.purchasing"]?.join(",")}/${selection.recipes?.["commerce.checkout"]?.join(",")}/${selection.addOns.join(",") || "no-addons"}`,
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const registry = yield* Effect.promise(
            async () =>
              await loadRegistry({ cwd: root, registryFile: "registry.json" })
          );
          const selected = yield* selectRegistryItems(registry, selection);
          const closure = yield* sourcePackageClosure(root, registry, selected);
          const definitions = yield* readTemplateDefinitions(
            selected.selectedItems,
            new Set()
          );
          const bindings = [...definitions].flatMap(([owner, definition]) =>
            (definition.slotBindings ?? []).map((binding) => ({
              ...binding,
              owner,
            }))
          );
          const output = new Map(closure.sources);
          for (const definition of definitions.values()) {
            for (const template of definition.templates ?? []) {
              output.set(
                template.target,
                yield* renderTemplate(
                  template,
                  bindings.filter(({ target }) => target === template.target),
                  yield* fs.readFileString(`${root}/${template.source}`),
                  (file) => fs.readFileString(`${root}/${file}`)
                )
              );
            }
          }
          const enabled = selection.addOns.includes("commerce-order-workflow");
          const provider = selection.providers.commerce;
          const connect = selection.addOns.includes(
            "commerce-commercetools-connect-proxy"
          );
          const webPackage = decodeManifest(
            new TextDecoder().decode(
              closure.manifests.get("apps/web/package.json")?.content
            )
          );
          const providerPackage = decodeManifest(
            new TextDecoder().decode(
              closure.manifests.get(
                `packages/commerce-${provider}/package.json`
              )?.content
            )
          );
          expect({
            program: output.has(
              "packages/commerce-core/lib/orders/process-order.ts"
            ),
            providerDependency:
              providerPackage.dependencies?.workflow !== undefined,
            route: output.has(
              `${provider === "commercetools" ? "apps/api" : "apps/web"}/app/api/commerce/order-events/route.ts`
            ),
            template: output.has(
              "packages/email/templates/order-notification.tsx"
            ),
            webDependency: webPackage.dependencies?.workflow !== undefined,
            workflow: output.has(
              `packages/commerce-${provider}/orders/workflow.ts`
            ),
          }).toEqual({
            program: enabled,
            providerDependency: enabled,
            route: enabled && !connect,
            template: enabled,
            webDependency: enabled && provider === "shopify",
            workflow: enabled,
          });
          expect({
            adapter: output.has(
              "packages/commerce-commercetools/webhooks/event.ts"
            ),
            integration: output.has(
              "packages/commerce-commercetools/orders/event-consumer.ts"
            ),
            receiver: output.has(
              "apps/api/app/webhooks/commercetools/route.ts"
            ),
            subscription:
              output
                .get("packages/commerce-commercetools/webhooks/subscription.ts")
                ?.includes("orderSubscription") ?? false,
          }).toEqual({
            adapter: provider === "commercetools",
            integration: provider === "commercetools" && enabled,
            receiver: provider === "commercetools",
            subscription: provider === "commercetools" && enabled,
          });
          expect(
            output.has(
              provider === "commercetools"
                ? "apps/web/app/api/revalidate/route.ts"
                : "apps/web/app/api/commerce/catalog-events/route.ts"
            )
          ).toBeTruthy();
          if (enabled) {
            expect(
              output.get(
                provider === "commercetools"
                  ? "apps/api/next.config.ts"
                  : "apps/web/next.config.ts"
              )
            ).toContain(
              provider === "commercetools"
                ? "withWorkflow"
                : "withOrderWorkflow"
            );
            if (!connect) {
              expect(
                output.get(
                  `${provider === "commercetools" ? "apps/api" : "apps/web"}/app/api/commerce/order-events/route.ts`
                )
              ).toContain("@repo/commerce-provider/orders/events");
            }
          }
          expect(composedWebTypeErrors(root, output, auth, provider)).toEqual(
            []
          );
        }).pipe(Effect.provide(NodeServices.layer)),
      { timeout: 120_000 }
    );
  }
}
