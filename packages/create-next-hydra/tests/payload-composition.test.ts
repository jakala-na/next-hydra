import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { loadRegistry } from "shadcn/registry";

import type { Selection } from "../src/model.ts";
import { selectRegistryItems } from "../src/selection.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const select = (selection: Selection) =>
  Effect.promise(
    async () => await loadRegistry({ cwd: root, registryFile: "registry.json" })
  ).pipe(
    Effect.flatMap((registry) => selectRegistryItems(registry, selection))
  );

describe("Payload capability ownership", () => {
  it.effect.each([
    {
      providers: { cms: "payload", search: "algolia" },
      slot: "search",
      recipes: undefined,
    },
    {
      providers: { cms: "payload", auth: "workos", commerce: "commercetools" },
      slot: "commerce",
      recipes: {
        "commerce.purchasing": ["b2c"],
        "commerce.checkout": ["custom"],
      },
    },
    {
      providers: { cms: "payload", auth: "clerk", commerce: "shopify" },
      slot: "commerce",
      recipes: {
        "commerce.purchasing": ["b2c"],
        "commerce.checkout": ["hosted"],
      },
    },
  ] as const)(
    "rejects unsupported brand provider combinations: $providers",
    ({ providers, slot, recipes }) =>
      Effect.gen(function* () {
        // Each selection works independently. Only the combination is invalid.
        yield* select({ providers, recipes, addOns: [] });
        yield* select({
          providers: { cms: providers.cms },
          addOns: ["payload-brands"],
        });
        const failure = yield* select({
          addOns: ["payload-brands"],
          providers,
          recipes,
        }).pipe(Effect.flip);
        expect(failure).toMatchObject({
          code: "PROVIDER_FORBIDDEN",
          details: { slot },
        });
      })
  );
});
