import { maskFragments } from "gql.tada";
import { describe, expect, it } from "vitest";

import { ParagraphHero } from "../components/blocks/hero-section";
import { getArticleTeaserCacheTags } from "../components/pages/article";
import { articleTeaserFragment } from "../components/pages/article-teaser-fragment";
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
    const hero = maskFragments([ParagraphHero.fragment], {
      actions: [],
      heroDescription: "Description",
      heroHeading: "Heading",
      image,
      tagline: null,
    });
    expect(ParagraphHero.getCacheTags(hero)).toEqual(["media:17"]);
  });

  it("keeps article and image invalidation independent for featured teasers", () => {
    const article = maskFragments([articleTeaserFragment], {
      created: { time: "2026-01-01" },
      id: "42",
      image,
      path: "/guide",
      summary: "Overview",
      title: "Guide",
    });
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
