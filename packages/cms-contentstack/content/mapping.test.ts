import { installedContentModel } from "@repo/cms-core";
import { defaultContent } from "@repo/cms-core/default-content";
import { describe, expect, it } from "vitest";

import { contentstackBlocks } from "./destination";

describe("Contentstack portable blocks", () => {
  it("maps links to native entry references, rich text and commerce IDs", () => {
    const profile = defaultContent(installedContentModel(true));
    const page = profile.entries.find((entry) => entry.type === "page")!;
    if (page.type !== "page") throw new Error("Expected page");
    const blocks = contentstackBlocks(
      {
        ...page,
        blocks: [
          ...page.blocks,
          {
            key: "copy",
            type: "rich-text",
            body: [
              { type: "paragraph", children: [{ text: "Wholesale supplies" }] },
            ],
          },
          {
            key: "drinks",
            type: "product-collection",
            title: "Drinks",
            categoryKey: "drinks",
            limit: 3,
          },
        ],
      },
      profile,
      {},
      { categories: { drinks: "native-category" } },
      { "maintenance-guide": { uid: "native-article", type: "article" } }
    );
    expect(blocks).toMatchObject([
      {
        hero_section: {
          cta: [
            { external_url: "/resources/preventive-maintenance-checklist" },
          ],
        },
      },
      {
        rich_text: {
          body: {
            type: "doc",
            children: [
              { type: "p", children: [{ text: "Wholesale supplies" }] },
            ],
          },
        },
      },
      {
        dynamic_product_collection: {
          product_category: { data: [{ id: "native-category" }] },
        },
      },
    ]);
  });
});
