import type { Block } from "payload";

export const productCollection: Block = {
  fields: [
    { name: "title", required: true, type: "text" },
    { name: "description", type: "textarea" },
    {
      admin: {
        description:
          "Commerce category ID. Leave empty to show the full catalog.",
      },
      name: "categoryId",
      type: "text",
    },
  ],
  slug: "productCollection",
};
