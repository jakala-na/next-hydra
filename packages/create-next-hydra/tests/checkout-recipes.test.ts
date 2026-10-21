import { fileURLToPath } from "node:url";

import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { loadRegistry } from "shadcn/registry";

import { selectRegistryItems } from "../src/selection.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));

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
