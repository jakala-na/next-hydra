import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Schema } from "effect";
import { loadRegistry } from "shadcn/registry";

import { ManifestJson } from "../src/packages.ts";
import { selectRegistryItems } from "../src/selection.ts";
import { readTemplateDefinitions, renderTemplate } from "../src/templates.ts";
import { composedWebTypeErrors } from "./fixtures/composed-web-types.ts";
import { sourcePackageClosure } from "./fixtures/source-package-closure.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const cases = [
  { flavor: "b2c", registration: false },
  { flavor: "b2b", registration: false },
  { flavor: "b2b", registration: true },
] as const;

for (const auth of ["clerk", "workos"]) {
  for (const { flavor, registration: registrationAlias } of cases) {
    const registration = flavor === "b2b";
    for (const api of [false, true]) {
      it.effect(
        `composes ${auth} ${flavor}, registration alias=${registrationAlias}, cart API=${api}`,
        () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const registry = yield* Effect.promise(
              async () =>
                await loadRegistry({ cwd: root, registryFile: "registry.json" })
            );
            const selected = yield* selectRegistryItems(registry, {
              addOns: [
                ...(registrationAlias
                  ? ["commerce-commercetools-company-registration"]
                  : []),
                ...(api
                  ? [
                      "commerce-commercetools-api",
                      "commerce-commercetools-checkout-api",
                    ]
                  : []),
              ],
              providers: {
                auth,
                cms: "contentstack",
                commerce: "commercetools",
              },
              recipes: {
                "commerce.purchasing": [flavor],
                "commerce.checkout": ["custom"],
              },
            });
            const names = new Set(
              selected.selectedItems.map(({ name }) => name)
            );
            const closure = yield* sourcePackageClosure(
              root,
              registry,
              selected
            );
            const checkoutPackage = yield* Schema.decodeEffect(ManifestJson)(
              new TextDecoder().decode(
                closure.manifests.get("packages/commerce-checkout/package.json")
                  ?.content
              )
            );
            const files = selected.selectedItems.flatMap(
              (item) => item.files ?? []
            );
            expect({
              admin: names.has("commerce-admin"),
              adminApp: files.some(({ target }) =>
                target?.startsWith("~/apps/admin/")
              ),
              apiApp: files.some(({ target }) =>
                target?.startsWith("~/apps/api/")
              ),
              b2b: names.has("commerce-b2b"),
              b2c: names.has("commerce-b2c"),
              backendCartApi: names.has("commerce-commercetools-api-backend"),
              cartApi: names.has("commerce-commercetools-api"),
              checkout: names.has("commerce-checkout"),
              checkoutApi: names.has("commerce-checkout-api"),
              checkoutCompanyDependency:
                checkoutPackage.devDependencies?.["@repo/commerce-b2b"],
              companyPaymentFixtures: files.some(({ target }) =>
                target?.endsWith("/e2e/@commerce/payment-options.steps.ts")
              ),
              complete: names.has("commerce-commercetools-complete-assembly"),
              registration: names.has("commerce-registration-api"),
              stripe: names.has("commerce-commercetools-stripe"),
              webInvitationHook: names.has(
                `auth-${auth}-company-member-webhook`
              ),
            }).toEqual({
              admin: registration,
              adminApp: registration,
              apiApp: registration,
              b2b: flavor === "b2b",
              b2c: flavor === "b2c",
              backendCartApi: false,
              cartApi: api,
              checkout: true,
              checkoutApi: false,
              checkoutCompanyDependency:
                flavor === "b2b" ? "workspace:*" : undefined,
              companyPaymentFixtures: flavor === "b2b",
              complete: false,
              registration,
              stripe: true,
              webInvitationHook: false,
            });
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
            const owners = new Map<string, number>();
            for (const { target } of files) {
              if (target) {
                owners.set(
                  target.replace(/^~\//u, ""),
                  (owners.get(target.replace(/^~\//u, "")) ?? 0) + 1
                );
              }
            }
            for (const definition of definitions.values()) {
              for (const template of definition.templates ?? []) {
                owners.set(
                  template.target,
                  (owners.get(template.target) ?? 0) + 1
                );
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
            expect([...owners].filter(([, count]) => count > 1)).toEqual([]);
            for (const { path, target } of files) {
              if (
                target?.startsWith("~/apps/web/") &&
                !output.has(target.slice(2)) &&
                /\.tsx?$/u.test(path)
              ) {
                output.set(
                  target.slice(2),
                  yield* fs.readFileString(`${root}/${path}`)
                );
              }
            }
            expect(composedWebTypeErrors(root, output, auth)).toEqual([]);
            const runtime = output.get("apps/web/lib/app-runtime.ts") ?? "";
            const config = output.get("apps/web/lib/commerce-config.ts") ?? "";
            const account =
              output.get("apps/web/app/[locale]/account/page.tsx") ?? "";
            const manifests =
              output.get("packages/auth-contract/permissions/storefront.ts") ??
              "";
            const openapi = output.get("apps/api/lib/openapi.ts") ?? "";
            expect({
              account: account.includes(
                `@repo/commerce-${flavor}/customer-account`
              ),
              apiCheckout: openapi.includes("CheckoutHttpApi"),
              apiPayments: (output.get("apps/api/env.ts") ?? "").includes(
                "payments-stripe"
              ),
              apiRegistration: openapi.includes("RegistrationHttpApi"),
              apiUrlRequired: (output.get("apps/web/env.ts") ?? "").includes(
                "apiKeys"
              ),
              b2bBindings: config.includes("@repo/commerce-b2b/bindings"),
              b2cBindings: config.includes("@repo/commerce-b2c/bindings"),
              checkoutBindings: config.includes(
                "@repo/commerce-checkout/bindings"
              ),
              company: runtime.includes("companyMemberManagementLayer"),
              companyPermissions: manifests.includes(
                '"company.members.invite"'
              ),
              otherAccount: account.includes(
                `@repo/commerce-${flavor === "b2c" ? "b2b" : "b2c"}`
              ),
              payments: runtime.includes(
                flavor === "b2c"
                  ? "commercetoolsStripeCardCheckoutPaymentsLayer"
                  : "commercetoolsStripeCheckoutPaymentsLayer"
              ),
              provisionApi: (
                output.get(
                  "packages/commerce-commercetools/cli/project-provisioning/runtime-applications.ts"
                ) ?? ""
              ).includes('"api"'),
              purchasing: runtime.includes(
                flavor === "b2c"
                  ? "b2cPurchasingContextLayer"
                  : "companyCommerceContextLayer"
              ),
              registrationLink: (
                output.get(
                  "apps/web/components/layout/commerce-account-links.ts"
                ) ?? ""
              ).includes("companyRegistrationPath"),
              workflow: runtime.includes("makeCheckoutApp"),
            }).toEqual({
              account: true,
              apiCheckout: false,
              apiPayments: false,
              apiRegistration: registration,
              apiUrlRequired: registration,
              b2bBindings: flavor === "b2b",
              b2cBindings: flavor === "b2c",
              checkoutBindings: true,
              company: flavor === "b2b",
              companyPermissions: flavor === "b2b",
              otherAccount: false,
              payments: true,
              provisionApi: registration,
              purchasing: true,
              registrationLink: registration,
              workflow: true,
            });
          }).pipe(Effect.provide(NodeServices.layer))
      );
    }
  }
}

it.effect(
  "rejects incompatible purchasing and checkout selections before rendering",
  () =>
    Effect.gen(function* () {
      const registry = yield* Effect.promise(
        async () =>
          await loadRegistry({ cwd: root, registryFile: "registry.json" })
      );
      for (const addOns of [
        ["commerce-commercetools-b2c", "commerce-commercetools-b2b"],
        ["commerce-commercetools-b2c", "commerce-commercetools-complete"],
        ["commerce-commercetools-b2b", "commerce-commercetools-checkout"],
        [
          "commerce-commercetools-checkout-api",
          "commerce-commercetools-checkout",
        ],
        [
          "commerce-commercetools-b2c",
          "commerce-commercetools-company-registration",
        ],
      ]) {
        const error = yield* selectRegistryItems(registry, {
          addOns,
          providers: {
            auth: "clerk",
            cms: "contentstack",
            commerce: "commercetools",
          },
        }).pipe(Effect.flip);
        expect(error._tag).toBe("IncompatibleSelection");
      }
    })
);
