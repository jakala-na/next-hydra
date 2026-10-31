import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Schema } from "effect";
import { loadRegistry } from "shadcn/registry";

import { selectRegistryItems } from "../src/selection.ts";
import {
  readTemplateDefinitions,
  renderTemplate,
  TemplateDefinition,
} from "../src/templates.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));

it.effect(
  "rejects Shopify customer accounts without the Shopify commerce provider",
  () =>
    Effect.gen(function* () {
      const registry = yield* Effect.promise(
        async () =>
          await loadRegistry({ cwd: root, registryFile: "registry.json" })
      );
      const error = yield* selectRegistryItems(registry, {
        addOns: ["commerce-shopify-customer-accounts"],
        providers: { auth: "clerk", cms: "contentstack" },
      }).pipe(Effect.flip);
      expect(error).toMatchObject({
        _tag: "IncompatibleSelection",
        missing: ["next-hydra/commerce/shopify"],
      });
    })
);

for (const auth of ["workos", "clerk"]) {
  for (const addOn of [
    "commerce-commercetools-checkout",
    "next-hydra/add-on/commercetools-checkout",
  ]) {
    it.effect(
      `selects complete provider checkout with ${auth} using ${addOn}`,
      () =>
        Effect.gen(function* () {
          const registry = yield* Effect.promise(
            async () =>
              await loadRegistry({ cwd: root, registryFile: "registry.json" })
          );
          const selected = yield* selectRegistryItems(registry, {
            addOns: [addOn],
            providers: { auth, cms: "contentstack", commerce: "commercetools" },
          });
          const names = selected.selectedItems.map((item) => item.name);
          expect(names).toContain("commerce-commercetools-checkout");
          expect(names).toContain("commerce-b2c");
          expect(names).not.toEqual(
            expect.arrayContaining(["commerce-checkout"])
          );
          for (const excluded of [
            "commerce-checkout",
            "commerce-checkout-web",
            "commerce-checkout-api",
            "payments-stripe",
            "commerce-b2b",
            "company-registration",
            "commerce-api",
            "commerce-admin",
            `auth-${auth}-commerce`,
          ]) {
            expect(names).not.toContain(excluded);
          }
          const targets = selected.selectedItems.flatMap((item) =>
            (item.files ?? []).map((file) => file.target)
          );
          expect(targets).toContain(
            "~/packages/commerce-commercetools/checkout/actions.ts"
          );
          expect(
            targets.some((target) => target?.startsWith("~/apps/api/"))
          ).toBeFalsy();
        })
    );
  }
  it.effect(`preserves the custom checkout default with ${auth}`, () =>
    Effect.gen(function* () {
      const registry = yield* Effect.promise(
        async () =>
          await loadRegistry({ cwd: root, registryFile: "registry.json" })
      );
      const selected = yield* selectRegistryItems(registry, {
        addOns: [],
        providers: { auth, cms: "contentstack", commerce: "commercetools" },
      });
      const names = selected.selectedItems.map((item) => item.name);
      expect(names).toEqual(
        expect.arrayContaining([
          "commerce-checkout",
          "commerce-checkout-web",
          "commerce-checkout-api",
          "commerce-b2b",
          "company-registration",
        ])
      );
      expect(names).not.toContain("commerce-commercetools-checkout");
      expect(
        selected.selectedItems.find(
          (item) =>
            item.name ===
            "commerce-commercetools-company-registration-integration"
        )?.files
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ target: "~/apps/api/package.json" }),
        ])
      );
      expect(
        selected.selectedItems
          .flatMap((item) => item.files ?? [])
          .some(
            (file) =>
              file.target ===
              "~/packages/commerce-commercetools/checkout/actions.ts"
          )
      ).toBeFalsy();
    })
  );
}

for (const auth of ["workos", "clerk"]) {
  for (const addOn of [
    "commerce-shopify-customer-accounts",
    "next-hydra/add-on/shopify-customer-accounts",
  ]) {
    it.effect(
      `selects Shopify Plus authenticated B2C with ${auth} using ${addOn}`,
      () =>
        Effect.gen(function* () {
          const registry = yield* Effect.promise(
            async () =>
              await loadRegistry({ cwd: root, registryFile: "registry.json" })
          );
          const selected = yield* selectRegistryItems(registry, {
            addOns: [addOn],
            providers: {
              auth,
              cms: "contentstack",
              commerce: "shopify",
            },
          });
          const names = selected.selectedItems.map((item) => item.name);
          expect(names).toEqual(
            expect.arrayContaining([
              "commerce-shopify-customer-accounts",
              "commerce-b2c",
              `auth-${auth}-shopify`,
            ])
          );
          const otherAuth = auth === "clerk" ? "workos" : "clerk";
          for (const excluded of [
            "commerce-shopify-b2c",
            "commerce-b2b",
            "company-registration",
            "commerce-checkout",
            "commerce-api",
            "commerce-admin",
            "payments-stripe",
            `auth-${auth}-commerce`,
            `auth-${otherAuth}`,
            `auth-${otherAuth}-shopify`,
          ]) {
            expect(names).not.toContain(excluded);
          }
          const targets = selected.selectedItems.flatMap((item) =>
            (item.files ?? []).map((file) => file.target)
          );
          expect(targets).toContain(
            `~/packages/auth-${auth}/docs/shopify-customer-accounts.md`
          );
          expect(targets).not.toContain(
            `~/packages/auth-${otherAuth}/docs/shopify-customer-accounts.md`
          );
          expect(
            targets.some((target) => target?.startsWith("~/apps/api/"))
          ).toBeFalsy();
          const recipe = selected.selectedItems.find(
            (item) => item.name === "commerce-shopify-customer-routes"
          );
          const definition = yield* Schema.decodeUnknownEffect(
            TemplateDefinition
          )(recipe?.meta?.composition ?? {});
          expect(
            definition.templates?.map((template) => template.target)
          ).toEqual(
            expect.arrayContaining([
              "apps/web/app/account/login/route.ts",
              "apps/web/app/account/authorize/route.ts",
              "apps/web/app/account/refresh/route.ts",
            ])
          );
        })
    );
  }
}

it.effect("rejects provider checkout without its commerce provider", () =>
  Effect.gen(function* () {
    const registry = yield* Effect.promise(
      async () =>
        await loadRegistry({ cwd: root, registryFile: "registry.json" })
    );
    expect(
      yield* selectRegistryItems(registry, {
        addOns: ["commerce-commercetools-checkout"],
        providers: { auth: "workos", cms: "contentstack" },
      }).pipe(Effect.flip)
    ).toMatchObject({ _tag: "IncompatibleSelection" });
  })
);

for (const auth of ["clerk", "workos"]) {
  it.effect(
    `installs shared personal-account workflows with Shopify and ${auth}`,
    () =>
      Effect.gen(function* () {
        const registry = yield* Effect.promise(
          async () =>
            await loadRegistry({ cwd: root, registryFile: "registry.json" })
        );
        const selected = yield* selectRegistryItems(registry, {
          addOns: ["commerce-shopify-customer-accounts"],
          providers: { auth, cms: "contentstack", commerce: "shopify" },
        });
        const definitions = yield* Effect.all(
          selected.selectedItems.map((item) =>
            Schema.decodeUnknownEffect(TemplateDefinition)(
              item.meta?.composition ?? {}
            )
          )
        );
        const route = definitions
          .flatMap((definition) => definition.templates ?? [])
          .find(
            ({ target }) => target === "apps/web/app/[locale]/account/page.tsx"
          );
        if (!route) {
          return yield* Effect.die(
            "Authenticated Shopify must install its account route"
          );
        }
        const fs = yield* FileSystem.FileSystem;
        const rendered = yield* renderTemplate(
          route,
          [],
          yield* fs.readFileString(`${root}/${route.source}`)
        );
        expect(rendered).toContain(
          "@repo/commerce-provider/customer-account/account-page"
        );
        expect(rendered).not.toContain("commerce-b2b");
        expect(
          selected.selectedItems
            .flatMap((item) => item.files ?? [])
            .map(({ target }) => target)
        ).toEqual(
          expect.arrayContaining([
            "~/packages/commerce-shopify/customer-account/address-book.ts",
            "~/packages/commerce-shopify/customer-account/profiles.ts",
          ])
        );
      }).pipe(Effect.provide(NodeServices.layer))
  );
}

it.effect(
  "keeps maintainer-only commerce checks outside both checkout assemblies",
  () =>
    Effect.gen(function* () {
      const registry = yield* Effect.promise(
        async () =>
          await loadRegistry({ cwd: root, registryFile: "registry.json" })
      );
      for (const addOns of [[], ["commerce-commercetools-checkout"]]) {
        const selected = yield* selectRegistryItems(registry, {
          addOns,
          providers: {
            auth: "workos",
            cms: "contentstack",
            commerce: "commercetools",
          },
        });
        const targets = selected.selectedItems.flatMap((item) =>
          (item.files ?? []).flatMap((file) =>
            file.target ? [file.target] : []
          )
        );
        expect(
          targets.filter(
            (target) =>
              target.startsWith("~/packages/commerce-core/scripts/") ||
              target.startsWith("~/packages/create-next-hydra/") ||
              target.endsWith("/attributes-boundary.test.ts") ||
              target === "~/packages/commerce-core/turbo.json"
          )
        ).toEqual([]);
      }
    })
);

for (const auth of ["workos", "clerk"]) {
  it.effect(
    `assembles Shopify guest B2C without company or custom checkout integrations with ${auth}`,
    () =>
      Effect.gen(function* () {
        const registry = yield* Effect.promise(
          async () =>
            await loadRegistry({ cwd: root, registryFile: "registry.json" })
        );
        const selected = yield* selectRegistryItems(registry, {
          addOns: [],
          providers: { auth, cms: "contentstack", commerce: "shopify" },
        });
        const names = selected.selectedItems.map((item) => item.name);
        expect(names).toEqual(
          expect.arrayContaining([
            "commerce-shopify",
            "commerce-shopify-b2c",
            "commerce-core",
            "commerce-b2c",
          ])
        );
        const shopify = selected.selectedItems.find(
          (item) => item.name === "commerce-shopify"
        );
        const composition = yield* Schema.decodeUnknownEffect(
          TemplateDefinition
        )(shopify?.meta?.composition ?? {});
        expect(composition.slotBindings).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              export: "createCommerceCommand",
              module: "@repo/commerce-provider/cli",
              slot: "commands",
              target: "apps/cli/src/program.ts",
            }),
          ])
        );
        for (const excluded of [
          "company-registration",
          "commerce-b2b",
          "commerce-checkout",
          "commerce-api",
          "commerce-admin",
          "payments-stripe",
          `auth-${auth}-commerce`,
          "auth-clerk-shopify",
          "auth-workos-shopify",
          "commerce-commercetools",
        ]) {
          expect(names).not.toContain(excluded);
        }
        const targets = selected.selectedItems.flatMap((item) =>
          (item.files ?? []).map((file) => file.target)
        );
        expect({
          apiApp: targets.some((target) => target?.startsWith("~/apps/api/")),
          companyPage: targets.includes(
            "~/apps/web/app/[locale]/account/company/page.tsx"
          ),
          otherAuthGuide: targets.some((target) =>
            target?.endsWith("/docs/shopify-customer-accounts.md")
          ),
          personalRegistration: targets.some((target) =>
            target?.includes("register/personal/page")
          ),
        }).toEqual({
          apiApp: false,
          companyPage: false,
          otherAuthGuide: false,
          personalRegistration: false,
        });
      })
  );
}

for (const commerce of [undefined, "commercetools", "shopify"] as const) {
  it.effect(
    `composes the ${commerce ?? "CMS-only"} header selector from the owning package`,
    () =>
      Effect.gen(function* () {
        const registry = yield* Effect.promise(
          async () =>
            await loadRegistry({ cwd: root, registryFile: "registry.json" })
        );
        const selected = yield* selectRegistryItems(registry, {
          addOns: [],
          providers: commerce
            ? { auth: "clerk", cms: "contentstack", commerce }
            : { cms: "contentstack" },
        });
        const definitions = yield* readTemplateDefinitions(
          selected.selectedItems,
          new Set()
        );
        const template = [...definitions.values()]
          .flatMap((definition) => definition.templates ?? [])
          .find(({ target }) => target === "apps/web/app/[locale]/layout.tsx");
        if (!template) {
          return yield* Effect.die("Missing web layout template");
        }
        const bindings = [...definitions]
          .flatMap(([owner, definition]) =>
            (definition.slotBindings ?? []).map((binding) => ({
              ...binding,
              owner,
            }))
          )
          .filter(({ target }) => target === template.target);
        const fs = yield* FileSystem.FileSystem;
        const source = yield* fs.readFileString(`${root}/${template.source}`);
        const layout = yield* renderTemplate(template, bindings, source);
        expect(layout).toContain("LocaleSelector");
        if (commerce) {
          expect(layout).toContain(
            'import { StoreSelector } from "@repo/commerce-core/store/store-selector"'
          );
          expect(layout).toContain(
            "[<StoreSelector />][0] ?? <LocaleSelector />"
          );
        } else {
          expect(layout).not.toContain("StoreSelector");
          expect(layout).toContain("[][0] ?? <LocaleSelector />");
        }
      }).pipe(Effect.provide(NodeServices.layer))
  );
}

for (const auth of ["clerk", "workos"]) {
  it.effect(
    `composes company purchasing and shared Shopify customer sessions with ${auth}`,
    () =>
      Effect.gen(function* () {
        const registry = yield* Effect.promise(
          async () =>
            await loadRegistry({ cwd: root, registryFile: "registry.json" })
        );
        const selected = yield* selectRegistryItems(registry, {
          addOns: ["commerce-shopify-b2b"],
          providers: { auth, cms: "contentstack", commerce: "shopify" },
        });
        const names = selected.selectedItems.map((item) => item.name);
        expect(names).toEqual(
          expect.arrayContaining([
            "commerce-b2b",
            "commerce-shopify-b2b",
            "commerce-shopify-customer-session",
            `auth-${auth}-shopify`,
            "company-registration",
            `auth-${auth}-invitations`,
            "commerce-registration-api",
            "commerce-admin",
            "commerce-registration-company-web",
            `auth-${auth}-commerce`,
          ])
        );

        for (const excluded of [
          "commerce-b2c",
          `auth-${auth}-company-member-webhook`,
        ]) {
          expect(names).not.toContain(excluded);
        }
        const definitions = yield* readTemplateDefinitions(
          selected.selectedItems,
          new Set()
        );
        const templates = [...definitions.values()].flatMap(
          (definition) => definition.templates ?? []
        );
        expect(templates.map((template) => template.target)).toEqual(
          expect.arrayContaining([
            "apps/web/app/[locale]/company/page.tsx",
            "apps/web/app/[locale]/account/page.tsx",
            "apps/web/app/account/authorize/route.ts",
          ])
        );
        expect(
          selected.selectedItems.flatMap((item) =>
            (item.files ?? []).map((file) => file.target)
          )
        ).toContain("~/apps/web/app/[locale]/account/company/page.tsx");
        expect(
          templates
            .filter(
              (template) => template.target === "apps/web/lib/app-runtime.ts"
            )
            .map((template) => template.source)
        ).toEqual([
          "packages/commerce-shopify/registry/templates/company/app-runtime.template.ts",
        ]);
        const targets = selected.selectedItems.flatMap((item) =>
          (item.files ?? []).map((file) => file.target)
        );
        expect({
          api: targets.some((target) => target?.startsWith("~/apps/api/")),
          invitationWebhook: targets.includes(
            `~/apps/web/app/api/webhooks/${auth}/route.ts`
          ),
        }).toEqual({ api: true, invitationWebhook: false });
      })
  );
}

it.effect("rejects mixed Shopify B2C and company assemblies", () =>
  Effect.gen(function* () {
    const registry = yield* Effect.promise(
      async () =>
        await loadRegistry({ cwd: root, registryFile: "registry.json" })
    );
    const result = yield* selectRegistryItems(registry, {
      addOns: ["commerce-shopify-b2b", "commerce-shopify-customer-accounts"],
      providers: { auth: "clerk", cms: "contentstack", commerce: "shopify" },
    }).pipe(Effect.flip);
    expect(result).toMatchObject({ _tag: "IncompatibleSelection" });
  })
);

for (const auth of ["clerk", "workos"]) {
  it.effect(
    `composes Shopify company registration with ${auth} without custom checkout`,
    () =>
      Effect.gen(function* () {
        const registry = yield* Effect.promise(
          async () =>
            await loadRegistry({ cwd: root, registryFile: "registry.json" })
        );
        const selected = yield* selectRegistryItems(registry, {
          addOns: ["commerce-shopify-company-registration"],
          providers: { auth, cms: "contentstack", commerce: "shopify" },
        });
        const names = selected.selectedItems.map((item) => item.name);
        expect(names).toEqual(
          expect.arrayContaining([
            "commerce-shopify-b2b",
            "commerce-registration-api",
            "commerce-admin",
            "commerce-registration-company-web",
            `auth-${auth}-commerce`,
          ])
        );
        for (const excluded of [
          "commerce-shopify-b2c",
          "commerce-b2c",
          "commerce-checkout",
          "commerce-api",
          "payments-stripe",
          `auth-${auth}-company-member-webhook`,
        ]) {
          expect(names).not.toContain(excluded);
        }
        const targets = selected.selectedItems.flatMap((item) =>
          (item.files ?? []).map((file) => file.target)
        );
        expect(targets).toContain(
          "~/apps/api/app/registrations/[[...rest]]/route.ts"
        );
        expect(targets).toContain(
          `~/apps/api/app/api/webhooks/${auth}/route.ts`
        );
        expect(targets).not.toContain("~/apps/api/app/address-book/route.ts");
      })
  );
}
