import type {
  ContentArticle,
  ContentPage,
  ContentProfile,
} from "@repo/cms-core";
import { describe, expect, it } from "vitest";

import { payloadModel, validatePayloadProfile, entryData } from "./profile";

describe("Portable content", () => {
  const model = payloadModel();
  const locale = model.defaultLocale;
  const entry: ContentPage = {
    key: "home",
    title: "Welcome",
    locale,
    type: "page",
    blocks: [],
    published: true,
    path: "/",
  };
  const guide: ContentArticle = {
    key: "equipment",
    title: "Equipment",
    locale,
    type: "article",
    published: true,
    path: "/equipment",
    summary: "Field guide",
    body: [],
    imageKey: "cover",
    publishedAt: "2024-02-29T05:30:00Z",
  };
  const article = { ...guide, key: "safety", path: "/safety", title: "Safety" };
  const profile: ContentProfile = {
    model,
    entries: [entry, guide, article],
    navigation: [],
    announcements: [],
    assets: [{ key: "cover", source: "cover.jpg", alt: { [locale]: "Cover" } }],
  };
  it("maps the article date and resolved media identity", () => {
    validatePayloadProfile(profile);
    expect(
      entryData(guide, profile, { assets: { cover: "45" }, categories: {} })
    ).toMatchObject({
      publishedAt: guide.publishedAt,
      image: 45,
    });
  });
  it("rejects conflicting publication dates for translations of the same guide", () => {
    expect(() => {
      validatePayloadProfile({
        ...profile,
        entries: [
          guide,
          { ...guide, locale: "another", publishedAt: "2001-01-01T00:00:00Z" },
        ],
      });
    }).toThrow(/publication date/u);
  });
  it("keeps a shared route while allowing translations to publish independently", () => {
    const draft = { ...entry, locale: "another", blocks: [], published: false };
    const translated = {
      ...profile,
      entries: [{ ...entry, published: true }, draft],
    };
    validatePayloadProfile(translated);
    const data = entryData(draft, translated, { assets: {}, categories: {} });
    expect(data._status).toBe("draft");
    expect(() => {
      validatePayloadProfile({
        ...translated,
        entries: [entry, { ...draft, path: "/alternate" }],
      });
    }).toThrow(/path/u);
  });
  it("resolves a featured relationship to the native article ID and CTA to its route", () => {
    const page = entryData(
      {
        ...entry,
        type: "page",
        blocks: [
          {
            type: "featured-articles",
            title: article.title,
            key: "selected",
            articleKeys: [article.key, guide.key],
          },
          {
            type: "hero",
            title: entry.title,
            key: "cta",
            links: [{ entryKey: article.key, label: article.title }],
          },
        ],
      },
      profile,
      {
        articles: { [guide.key]: "12", [article.key]: "37" },
        assets: {},
        categories: {},
      }
    );
    expect(page).toMatchObject({
      blocks: [{ articles: [37, 12] }, { links: [{ url: article.path }] }],
    });
  });
});
