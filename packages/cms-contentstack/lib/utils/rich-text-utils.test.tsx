import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { renderRichText } from "./rich-text-utils";

const reference = (attrs: Record<string, string>) => ({
  attrs: {},
  children: [
    { attrs, children: [{ text: "" }], type: "reference", uid: "ref" },
  ],
  type: "doc",
  uid: "doc",
});

describe(renderRichText, () => {
  it("renders an image placed in the text", () => {
    const html = renderToStaticMarkup(
      renderRichText(
        reference({
          alt: "A crane",
          "asset-link": "https://images.example.com/crane.png",
          "asset-type": "image/png",
          "display-type": "display",
          type: "asset",
        })
      )
    );
    expect(html).toContain('src="https://images.example.com/crane.png"');
    expect(html).toContain('alt="A crane"');
  });

  it("links an embedded entry by its title", () => {
    const html = renderToStaticMarkup(
      renderRichText(reference({ type: "entry" }), {
        edges: [
          { node: { __typename: "Article", title: "Guide", url: "/guide" } },
        ],
      })
    );
    expect(html).toContain('href="/guide"');
    expect(html).toContain("Guide");
  });
});
