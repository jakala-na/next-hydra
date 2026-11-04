import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { loadRegistry } from "shadcn/registry";

import type { Selection } from "../src/model.ts";
import { selectRegistryItems } from "../src/selection.ts";
import { sourcePackageClosure } from "./fixtures/source-package-closure.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
type Providers = {
  -readonly [Key in keyof Selection["providers"]]: Selection["providers"][Key];
};
const optionalApis = [
  [],
  ["commerce-commercetools-api"],
  ["commerce-commercetools-checkout-api"],
  ["commerce-commercetools-api", "commerce-commercetools-checkout-api"],
];

for (const cms of ["contentstack", "drupal"]) {
  for (const auth of [undefined, "clerk", "workos"]) {
    const cases = [
      { addOns: [], commerce: undefined },
      { addOns: [], commerce: "commercetools" },
      {
        addOns: ["commerce-commercetools-complete"],
        commerce: "commercetools",
      },
      ...["b2c", "b2b", "company-registration"].flatMap((flavor) =>
        optionalApis.map((apis) => ({
          addOns: [`commerce-commercetools-${flavor}`, ...apis],
          commerce: "commercetools",
        }))
      ),
      ...[[], ["commerce-commercetools-api"]].map((apis) => ({
        addOns: ["commerce-commercetools-checkout", ...apis],
        commerce: "commercetools",
      })),
      ...[
        [],
        ["commerce-shopify-customer-accounts"],
        ["commerce-shopify-b2b"],
        ["commerce-shopify-company-registration"],
      ].flatMap((flavor) =>
        [[], ["commerce-shopify-api"]].map((apis) => ({
          addOns: [...flavor, ...apis],
          commerce: "shopify",
        }))
      ),
    ];
    const authCases =
      auth === undefined
        ? cases.filter(({ commerce }) => commerce === undefined)
        : cases;
    const withSearch = authCases.flatMap((entry) =>
      // Shopify Product indexing has no connector yet; do not certify that combination here.
      (entry.commerce === "shopify" ? [undefined] : [undefined, "algolia"]).map(
        (search) => ({ ...entry, search })
      )
    );
    for (const { commerce, addOns, search } of withSearch) {
      it.effect(
        `completes ${cms}/${auth ?? "no auth"}/${commerce ?? "CMS"}/${search ?? "no search"}: ${addOns.join(", ") || "default"}`,
        () =>
          Effect.gen(function* () {
            const registry = yield* Effect.promise(
              async () =>
                await loadRegistry({ cwd: root, registryFile: "registry.json" })
            );
            const providers: Providers = { cms };
            if (auth !== undefined) {
              providers.auth = auth;
            }
            if (commerce !== undefined) {
              providers.commerce = commerce;
            }
            if (search !== undefined) {
              providers.search = search;
            }
            const selected = yield* selectRegistryItems(registry, {
              addOns,
              providers,
            });
            const completed = yield* sourcePackageClosure(
              root,
              registry,
              selected
            );
            const names = new Set(
              selected.selectedItems.map((item) => item.name)
            );
            const company = names.has("commerce-b2b");
            const customCheckout = names.has("commerce-checkout");
            const registration = names.has("commerce-registration-api");
            const otherProvider =
              commerce === "shopify" ? "commercetools" : "shopify";
            const definitions = selected.selectedItems.flatMap(
              (item) => item.files ?? []
            );
            expect({
              admin: completed.manifests.has("apps/admin/package.json"),
              api: completed.manifests.has("apps/api/package.json"),
              b2b: completed.manifests.has(
                "packages/commerce-b2b/package.json"
              ),
              checkout: completed.manifests.has(
                "packages/commerce-checkout/package.json"
              ),
              companyFixtures: definitions.some(({ target }) =>
                target?.endsWith("/company-payment-options.feature")
              ),
              otherProvider: completed.manifests.has(
                `packages/commerce-${otherProvider}/package.json`
              ),
              search: completed.manifests.has(
                "packages/search-algolia/package.json"
              ),
              stripe: completed.manifests.has(
                "packages/payments-stripe/package.json"
              ),
            }).toEqual({
              admin: registration,
              api: registration || commerce === "commercetools",
              b2b: company,
              checkout: customCheckout,
              companyFixtures: customCheckout && company,
              otherProvider: false,
              search: search === "algolia",
              stripe: customCheckout,
            });
          }).pipe(Effect.provide(NodeServices.layer))
      );
    }
  }
}
