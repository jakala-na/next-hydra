import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Schema } from "effect";

import type { Selection } from "../src/model.ts";
import { ManifestJson } from "../src/packages.ts";
import { Workspaces } from "../src/workspaces.ts";
import { liveWorkspace } from "./fixtures/live-workspace.ts";

const sourceRoot = fileURLToPath(new URL("../../../", import.meta.url));
const selections: readonly Selection[] = [
  {
    addOns: ["commerce-shopify-customer-accounts"],
    providers: { auth: "clerk", cms: "contentstack", commerce: "shopify" },
  },
  {
    addOns: [],
    providers: { cms: "contentstack", search: "algolia" },
  },
  {
    addOns: ["commerce-commercetools-b2c", "commerce-commercetools-api"],
    providers: {
      auth: "workos",
      cms: "drupal",
      commerce: "commercetools",
      search: "algolia",
    },
  },
  {
    addOns: ["commerce-commercetools-b2c"],
    providers: {
      auth: "clerk",
      cms: "contentstack",
      commerce: "commercetools",
    },
  },
  {
    addOns: [
      "commerce-commercetools-b2b",
      "commerce-commercetools-checkout-api",
    ],
    providers: { auth: "workos", cms: "drupal", commerce: "commercetools" },
  },
  {
    addOns: [
      "commerce-commercetools-company-registration",
      "commerce-commercetools-api",
    ],
    providers: {
      auth: "clerk",
      cms: "contentstack",
      commerce: "commercetools",
    },
  },
  {
    addOns: [],
    providers: {
      auth: "workos",
      cms: "contentstack",
      commerce: "commercetools",
    },
  },
  {
    addOns: ["commerce-commercetools-checkout"],
    providers: { auth: "workos", cms: "drupal", commerce: "commercetools" },
  },
  {
    addOns: [],
    providers: { auth: "workos", cms: "contentstack", commerce: "shopify" },
  },
  {
    addOns: ["commerce-shopify-b2b"],
    providers: { auth: "clerk", cms: "drupal", commerce: "shopify" },
  },
  {
    addOns: ["commerce-shopify-company-registration"],
    providers: { auth: "workos", cms: "drupal", commerce: "shopify" },
  },
];

for (const selection of selections) {
  it.live(
    `materializes ${selection.providers.cms}/${selection.providers.auth ?? "no auth"}/${selection.providers.commerce ?? "CMS"}/${selection.providers.search ?? "no search"}: ${selection.addOns.join(", ") || "default"}`,
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const destination = yield* fs.makeTempDirectoryScoped({
          prefix: "commerce-composition-",
        });
        const workspace = yield* (yield* Workspaces).fresh({
          destination,
          name: "demo-storefront",
          selection,
          source: { kind: "working-tree", root: sourceRoot },
        });
        const report = yield* workspace.materialize({
          environment: "preserve",
          git: "skip",
          install: "skip",
        });
        expect(report.environmentFilesCreated).toEqual([]);
        const files = new Set(report.files);
        const history = files.has(
          "apps/web/app/[locale]/account/orders/page.tsx"
        );
        const authenticatedHistory =
          selection.providers.commerce === "commercetools" ||
          selection.addOns.some((item) =>
            [
              "commerce-shopify-customer-accounts",
              "commerce-shopify-b2b",
              "commerce-shopify-company-registration",
            ].includes(item)
          );
        expect(history).toBe(authenticatedHistory);
        expect(
          files.has("apps/web/app/[locale]/account/orders/[id]/page.tsx")
        ).toBe(authenticatedHistory);
        const customCheckout = files.has(
          "packages/commerce-checkout/package.json"
        );
        const company = files.has("packages/commerce-b2b/package.json");
        const env = yield* fs.readFileString(`${destination}/apps/web/env.ts`);
        expect(env.includes("apiKeys")).toBe(
          files.has("apps/api/package.json")
        );
        if (customCheckout) {
          const checkout = yield* Schema.decodeEffect(ManifestJson)(
            yield* fs.readFileString(
              `${destination}/packages/commerce-checkout/package.json`
            )
          );
          expect(checkout.devDependencies?.["@repo/commerce-b2b"]).toBe(
            company ? "workspace:*" : undefined
          );
        }
        expect({
          admin: files.has("apps/admin/package.json"),
          companyFixtures: files.has(
            "packages/commerce-checkout/e2e/@commerce/authenticated-checkout.feature"
          ),
          privateEnvironment: yield* fs.exists(
            `${destination}/.env.bootstrap.local`
          ),
          stripe: files.has("packages/payments-stripe/package.json"),
          webEnvironment: yield* fs.exists(`${destination}/apps/web/env.ts`),
        }).toEqual({
          admin: files.has("apps/api/package.json"),
          companyFixtures: customCheckout && company,
          privateEnvironment: false,
          stripe: customCheckout,
          webEnvironment: true,
        });
      }).pipe(
        Effect.provide(
          liveWorkspace.pipe(Layer.provideMerge(NodeServices.layer))
        )
      ),
    { timeout: 120_000 }
  );
}
