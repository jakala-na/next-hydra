import { maskFragments } from "gql.tada";
import { describe, expect, it } from "vitest";

import { toCanvasArticleTeaser } from "../canvas-components/article-card";
import {
  DrupalHeroSection,
  ParagraphHero,
} from "../components/blocks/hero-section";
import {
  articleSummaryFragment,
  toArticleSummary,
} from "../components/pages/article-summary";
import {
  articleTeaserFragment,
  getArticleTeaserCacheTags,
  toArticleTeaser,
} from "../components/pages/article-teaser";
import { getNodeCacheTag } from "./cache-tags";

describe("Drupal media dependencies", () => {
  const image = {
    __typename: "MediaImage",
    id: "17",
    mediaImage: {
      alt: "An excavator",
      height: 320,
      url: "/hero.jpg",
      width: 640,
    },
  } as const;

  it("tags a hero with the referenced image", () => {
    const hero = maskFragments([DrupalHeroSection], {
      actions: [],
      heroDescription: "Description",
      heroHeading: "Heading",
      image,
      tagline: null,
    });
    expect(ParagraphHero.getCacheTags(hero)).toEqual(["media:17"]);
  });

  it("preserves the crop token and actual dimensions in Canvas cards", () => {
    const crop = {
      alt: "An excavator",
      height: 400,
      src: "https://cms.example.org/card.jpg?h=position&itok=tag",
      width: 640,
    };
    const article = {
      __type: "article",
      __url: "/guide",
      field_image: { __type: "image", __url: null, article_card: crop },
      field_summary: "Overview",
      label: "Guide",
    };
    expect(toCanvasArticleTeaser(article, "en-US")?.image).toEqual({
      altText: crop.alt,
      height: crop.height,
      url: crop.src,
      width: crop.width,
    });
  });

  it("keeps article and image invalidation independent for featured teasers", () => {
    const summary = maskFragments([articleSummaryFragment], {
      created: { time: "2026-01-01" },
      id: "42",
      image,
      path: "/guide",
      summary: "Overview",
      title: "Guide",
    });
    const card = { url: "/style?itok=tag&h=position", width: 512, height: 320 };
    const article = maskFragments([articleTeaserFragment], {
      ...summary,
      image: {
        ...image,
        mediaImage: { ...image.mediaImage, variations: [card] },
      },
    });
    expect(toArticleSummary(summary, "en-US")?.image?.url).toBe(
      image.mediaImage.url
    );
    expect(toArticleTeaser(article, "en-US")?.image).toEqual({
      ...card,
      altText: image.mediaImage.alt,
    });
    const withoutCrop = maskFragments([articleTeaserFragment], {
      ...summary,
      image: { ...image, mediaImage: { ...image.mediaImage, variations: [] } },
    });
    expect(toArticleTeaser(withoutCrop, "en-US")?.image?.url).toBe(
      image.mediaImage.url
    );
    expect(getArticleTeaserCacheTags(article)).toEqual(["node:42", "media:17"]);
  });
});

describe("Drupal node cache tags", () => {
  it("returns a node's entity cache tag", () => {
    expect(getNodeCacheTag({ id: "42" })).toBe("node:42");
  });

  it("rejects UUIDs where Drupal's numeric entity ID is required", () => {
    expect(() =>
      getNodeCacheTag({
        id: "40cb84f8-f472-459f-9ee5-ce08c629ed5d",
      })
    ).toThrow("Expected a numeric Drupal node ID");
  });
});
