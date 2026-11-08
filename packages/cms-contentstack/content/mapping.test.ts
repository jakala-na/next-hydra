import { installedContentModel } from "@repo/cms-core";
import { defaultContent } from "@repo/cms-core/default-content";
import { describe, expect, it } from "vitest";

import { contentstackBlocks } from "./destination";

describe("Contentstack portable blocks", () => {
  it("maps links to native entry references, rich text and commerce IDs", () => {
    const profile = defaultContent(installedContentModel(true));
    const page = profile.entries.find((entry) => entry.type === "page")!;
    if (page.type !== "page") {
      throw new Error("Expected page");
    }
    const blocks = contentstackBlocks(
      {
        ...page,
        blocks: [
          ...page.blocks,
          {
            body: [
              { children: [{ text: "Wholesale supplies" }], type: "paragraph" },
            ],
            key: "copy",
            type: "rich-text",
          },
          {
            categoryKey: "drinks",
            key: "drinks",
            limit: 3,
            title: "Drinks",
            type: "product-collection",
          },
        ],
      },
      profile,
      { assets: {}, categories: { drinks: "native-category" } }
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
            children: [
              { children: [{ text: "Wholesale supplies" }], type: "p" },
            ],
            type: "doc",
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

describe("Localized modular-block contract", () => {
  it("preserves the master UID and non-localizable inheritance on repeated updates", async () => {
    const { localizedBlockMetadata } = await import("./localized-blocks");
    const fromMaster = { uid: "master-product-block" };
    expect(
      localizedBlockMetadata(fromMaster, {
        key: "drinks",
        type: "product-collection",
        categoryKey: "drinks",
        title: "Drinks",
        limit: 3,
      })
    ).toEqual({
      uid: "master-product-block",
      non_localizable_content: true,
    });
    expect(
      localizedBlockMetadata(fromMaster, {
        key: "hero",
        type: "hero",
        title: "Welcome",
      })
    ).toEqual({
      uid: "master-product-block",
    });
  });
});
