import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ArticleCard } from "./article-card";
import { CmsImage } from "./image";
import type { CmsImageData } from "./image";

const sizes = "(min-width: 768px) 50vw, 100vw";
const source = { altText: "An editorial photograph", url: "/photo.jpg" };

function renderImage(image: CmsImageData) {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(
    <CmsImage fallbackClassName="aspect-video" image={image} sizes={sizes} />
  );
  const element = container.querySelector("img");
  if (!element) {
    throw new Error("Expected an image");
  }
  return element;
}

describe("CMS image presentation", () => {
  it("preserves the supplied aspect ratio and offers responsive widths", () => {
    const portrait = { ...source, width: 900, height: 1350 };
    const element = renderImage(portrait);
    expect(element.width).toBe(portrait.width);
    expect(element.height).toBe(portrait.height);
    expect(element.sizes).toBe(sizes);
    expect(element.srcset.match(/\d+w\b/gu)?.length).toBeGreaterThan(1);
  });

  it("offers a small source for desktop search thumbnails", () => {
    const container = document.createElement("div");
    container.innerHTML = renderToStaticMarkup(
      <ArticleCard
        layout="row"
        article={{
          id: "article",
          href: new URL("https://example.org/article"),
          title: "Example",
          summary: "Summary",
          image: { ...source, width: 960, height: 600 },
        }}
      />
    );
    const candidates = container.querySelector("img")?.srcset ?? "";
    const widths = Array.from(
      candidates.matchAll(/(?<width>\d+)w\b/gu),
      (match) => Number(match.groups?.width)
    );
    expect(widths.some((width) => width >= 224 && width < 448)).toBeTruthy();
  });

  it("keeps a responsive image when dimensions are missing", () => {
    const element = renderImage(source);
    expect(element.alt).toBe(source.altText);
    expect(element.srcset).toMatch(/\d+w\b/u);
  });

  it("preserves the direct URL for images requiring browser credentials", () => {
    const image = { ...source, width: 600, height: 400, unoptimized: true };
    const element = renderImage(image);
    expect(element.getAttribute("src")).toBe(image.url);
    expect(element.srcset).toBe("");
  });
});
