import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";
import { loadRegistry } from "shadcn/registry";

import { selectRegistryItems } from "../src/selection.ts";
import { readTemplateDefinitions, renderTemplate } from "../src/templates.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const configurations = ["clerk", "workos"].flatMap((auth) =>
  [false, true].map((hosted) => ({ auth, hosted }))
);

describe("commercetools HTTP API recipes", () => {
  it.each(configurations)(
    "installs the optional commercetools API with $auth, hosted=$hosted",
    async ({ auth, hosted }) => {
      await Effect.runPromise(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const registry = yield* Effect.promise(
            async () =>
              await loadRegistry({ cwd: root, registryFile: "registry.json" })
          );
          const selected = yield* selectRegistryItems(registry, {
            addOns: [
              "commerce-commercetools-api",
              ...(hosted ? ["commerce-commercetools-checkout"] : []),
            ],
            providers: { auth, cms: "contentstack", commerce: "commercetools" },
          });
          const names = selected.selectedItems.map((item) => item.name);
          expect(names).toContain("commerce-commercetools-api");
          if (hosted) {
            const excluded = new Set([
              "commerce-checkout",
              "commerce-checkout-api",
              "payments-stripe",
              "commerce-b2b",
              "commerce-api",
              "commerce-admin",
              "commerce-commercetools-api-backend",
            ]);
            expect(names.filter((name) => excluded.has(name))).toEqual([]);
            expect(
              selected.selectedItems
                .flatMap((item) => item.files ?? [])
                .some((file) => file.target?.startsWith("~/apps/api/"))
            ).toBeFalsy();
          } else {
            expect(names).toContain("commerce-commercetools-api-backend");
          }
          const definitions = yield* readTemplateDefinitions(
            selected.selectedItems,
            new Set()
          );
          const api = definitions.get("commerce-commercetools-api");
          expect(api?.templates?.map((template) => template.target)).toEqual([
            "apps/web/app/api/commerce/[[...rest]]/route.ts",
            "apps/web/app/api/commerce/openapi.json/route.ts",
          ]);
          const route = api?.templates?.[0];
          if (!route) {
            return yield* Effect.die(
              new Error("Missing commerce route template")
            );
          }
          const rendered = yield* renderTemplate(
            route,
            [],
            yield* fs.readFileString(`${root}${route.source}`)
          );
          expect(rendered).toContain("commerceApp: CommerceBaseApp");
          expect(rendered).not.toContain("checkoutCartsLayer");
        }).pipe(Effect.provide(NodeServices.layer))
      );
    }
  );

  it.each(["clerk", "workos"])(
    "keeps the existing backend cart/catalog routes with %s and no API add-on",
    async (auth) => {
      await Effect.runPromise(
        Effect.gen(function* () {
          const registry = yield* Effect.promise(
            async () =>
              await loadRegistry({ cwd: root, registryFile: "registry.json" })
          );
          const selected = yield* selectRegistryItems(registry, {
            addOns: [],
            providers: { auth, cms: "contentstack", commerce: "commercetools" },
          });
          const definitions = yield* readTemplateDefinitions(
            selected.selectedItems,
            new Set()
          );
          expect(
            definitions
              .get("commerce-commercetools-api-backend")
              ?.templates?.map((template) => template.target)
          ).toEqual([
            "apps/api/app/cart/[[...rest]]/route.ts",
            "apps/api/app/products/[[...rest]]/route.ts",
            "apps/api/app/orders/[[...rest]]/route.ts",
          ]);
          expect(definitions.has("commerce-commercetools-api")).toBeFalsy();
          const checkout = selected.selectedItems.find(
            (item) => item.name === "commerce-checkout-api"
          );
          expect(checkout?.files?.map((file) => file.path)).not.toEqual(
            expect.arrayContaining(["app/cart/[[...rest]]/route.ts"])
          );
        })
      );
    }
  );

  it.each([undefined, "shopify"])(
    "rejects the commercetools API add-on with commerce=%s",
    async (commerce) => {
      await Effect.runPromise(
        Effect.gen(function* () {
          const registry = yield* Effect.promise(
            async () =>
              await loadRegistry({ cwd: root, registryFile: "registry.json" })
          );
          const providers =
            commerce === undefined
              ? { auth: "clerk", cms: "contentstack" }
              : { auth: "clerk", cms: "contentstack", commerce };
          const error = yield* selectRegistryItems(registry, {
            addOns: ["commerce-commercetools-api"],
            providers,
          }).pipe(Effect.flip);
          expect(error).toMatchObject({
            _tag: "IncompatibleSelection",
            missing: ["next-hydra/commerce/commercetools"],
          });
        })
      );
    }
  );

  it("omits storefront HTTP routes from hosted checkout unless selected", async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const registry = yield* Effect.promise(
          async () =>
            await loadRegistry({ cwd: root, registryFile: "registry.json" })
        );
        const selected = yield* selectRegistryItems(registry, {
          addOns: ["commerce-commercetools-checkout"],
          providers: {
            auth: "clerk",
            cms: "contentstack",
            commerce: "commercetools",
          },
        });
        const definitions = yield* readTemplateDefinitions(
          selected.selectedItems,
          new Set()
        );
        expect(definitions.has("commerce-commercetools-api")).toBeFalsy();
        expect(
          definitions.has("commerce-commercetools-api-backend")
        ).toBeFalsy();
      })
    );
  });
});
