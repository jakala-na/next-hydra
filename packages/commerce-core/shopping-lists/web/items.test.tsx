import { Effect, Schema } from "effect";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ShoppingList } from "../../domain/shopping-list";
import { ProductVariantCard } from "../../product/model";
import { ProductDiscovery } from "../../product/product-discovery";
import type { ShoppingListAction } from "./action-contract";
import { ShoppingListItems } from "./items";

interface CatalogStub {
  products: unknown[];
  unavailable: boolean;
}

const catalog = vi.hoisted(
  (): CatalogStub => ({
    unavailable: false,
    products: [],
  })
);
// oxlint-disable-next-line anti-slop/no-module-mocking, vitest/prefer-import-in-mock -- The component reads translations from the request; keys stand in for text, so the stub is not a full translator.
vi.mock("@repo/i18n", () => ({
  getTranslations: () => (key: string) => key,
}));
// oxlint-disable-next-line anti-slop/no-module-mocking -- Server actions need a running server.
vi.mock(import("./actions"), () => ({
  saveShoppingList: vi.fn<ShoppingListAction>(),
}));
// oxlint-disable-next-line anti-slop/no-module-mocking -- The form has its own tests; here only its place in the list matters.
vi.mock(import("./form"), () => ({
  ConnectedShoppingListForm: ({
    label,
    children,
  }: {
    label: string;
    children?: ReactNode;
  }) => (
    <form>
      {children}
      <button type="submit">{label}</button>
    </form>
  ),
}));
// oxlint-disable-next-line anti-slop/no-module-mocking, vitest/prefer-import-in-mock -- A server component cannot receive its runtime, and the stub provides only the catalog service.
vi.mock("../../product/catalog-runtime", () => ({
  CatalogRuntime: {
    run: async (
      _locale: string,
      effect: Effect.Effect<unknown, unknown, ProductDiscovery>
    ) => {
      if (catalog.unavailable) {
        throw new Error("Catalog context unavailable");
      }
      return await Effect.runPromise(
        effect.pipe(
          Effect.provide(
            ProductDiscovery.testLayer({
              findVariantCards: () =>
                Effect.succeed(
                  Schema.decodeUnknownSync(Schema.Array(ProductVariantCard))(
                    catalog.products
                  )
                ),
            })
          )
        )
      );
    },
  },
}));

const list = Schema.decodeUnknownSync(ShoppingList)({
  id: "list",
  revision: "r1",
  storeKey: "store",
  purpose: "shopping",
  name: { en: "Weekly" },
  ownership: { _tag: "Customer", authUserId: "site-user" },
  createdAt: new Date(),
  updatedAt: new Date(),
  items: [
    {
      id: "line",
      variantId: "opaque-variant",
      quantity: 2,
      addedAt: new Date(),
    },
  ],
});
const render = async () => {
  const element = await ShoppingListItems({
    locale: "en-US",
    list,
    fields: {},
  });
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(element);
  return container;
};

describe("Saved product rows", () => {
  afterEach(() => {
    catalog.unavailable = false;
    catalog.products = [];
  });

  it("shows product identity, selected options and the saved quantity", async () => {
    catalog.products = [
      {
        id: "opaque-variant",
        productId: "product",
        slug: "trail-jacket",
        title: "Trail jacket",
        featuredImage: {
          url: "https://images.example.com/jacket.png",
          altText: "Blue trail jacket",
        },
        options: [
          { name: "Color", value: "Blue" },
          { name: "Size", value: "Large" },
        ],
        availability: { availableForSale: true },
      },
    ];
    const view = await render();
    const link = view.querySelector("a");
    expect({
      href: link?.getAttribute("href"),
      image: view.querySelector("img")?.alt,
      quantity: view.querySelector<HTMLInputElement>('input[name="quantity"]')
        ?.value,
      title: link?.textContent,
    }).toStrictEqual({
      href: "/en-US/products/trail-jacket?variant=opaque-variant",
      image: "Blue trail jacket",
      quantity: "2",
      title: "Trail jacket",
    });
    const options = view.querySelector("dl")?.textContent;
    expect(options).toContain("Color:Blue");
    expect(options).toContain("Size:Large");
  });

  it("keeps unavailable product lines removable", async () => {
    const view = await render();
    expect(view.textContent).toContain("removedProduct");
    expect(
      [...view.querySelectorAll("button")].map((button) => button.textContent)
    ).toContain("remove");
  });

  it("keeps rows editable when catalog context fails", async () => {
    catalog.unavailable = true;
    const view = await render();
    expect(view.querySelector('[role="status"]')?.textContent).toBe(
      "catalogUnavailable"
    );
    expect(view.textContent).toContain("productDetailsUnavailable");
    expect(
      view.querySelector<HTMLInputElement>('input[name="quantity"]')?.value
    ).toBe("2");
  });
});
