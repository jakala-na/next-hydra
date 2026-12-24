import type { RegistryCatalog } from "../../src/shadcn.ts";

export const shopCatalog = (purchasingMax = 1): RegistryCatalog => ({
  homepage: "",
  items: [
    { name: "app-web", type: "registry:item" },
    {
      name: "shop",
      type: "registry:item",
      meta: {
        nextHydra: {
          id: "example/shop",
          kind: "provider",
          slot: "commerce",
          binding: { specifier: "workspace:@example/shop@*" },
          recipeGroups: [
            {
              id: "buying",
              title: "Who can buy?",
              order: 1,
              min: 1,
              max: purchasingMax,
              choices: [
                { value: "consumers", title: "Consumers", recipe: "consumers" },
                { value: "companies", title: "Companies", recipe: "companies" },
              ],
            },
            {
              id: "checkout",
              title: "Checkout",
              order: 2,
              min: 1,
              max: 1,
              autoSelectSingle: true,
              choices: [
                { value: "custom", title: "Custom checkout", recipe: "custom" },
                {
                  value: "hosted",
                  title: "Hosted checkout",
                  recipe: "hosted",
                  description: "Consumers only",
                },
              ],
            },
          ],
        },
      },
    },
    ...["consumers", "companies", "custom"].map((name) => ({
      name,
      type: "registry:item" as const,
      meta: { nextHydra: { id: `example/${name}`, kind: "recipe" } },
    })),
    {
      name: "hosted",
      type: "registry:item",
      meta: {
        nextHydra: {
          id: "example/hosted",
          kind: "recipe",
          compatibility: { requires: ["example/consumers"] },
        },
      },
    },
    {
      name: "reports",
      type: "registry:item",
      title: "Reports",
      meta: { nextHydra: { id: "example/reports", kind: "add-on" } },
    },
  ],
  name: "prompts",
});
