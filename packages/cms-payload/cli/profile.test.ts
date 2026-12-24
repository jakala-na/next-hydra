import { describe, expect, it } from "vitest";

import {
  payloadModel,
  starterContent,
  validatePayloadProfile,
  entryData,
} from "./profile";

describe("Portable content", () => {
  const profile = starterContent(payloadModel());
  const entry = profile.entries.find((item) => item.type === "page");
  if (!entry) {
    throw new Error("A page fixture is required");
  }
  it("prevents one locale overwriting another's route or publication status", () => {
    const translation = { ...entry, locale: "another" };
    for (const change of [
      { path: "/alternate" },
      { published: !entry.published },
    ]) {
      expect(() => {
        validatePayloadProfile({
          ...profile,
          entries: [entry, { ...translation, ...change }],
        });
      }).toThrow(/path|publication/u);
    }
  });
  it("resolves a featured relationship to the native article ID and CTA to its route", () => {
    const article = profile.entries.find(
      (item) => item.type === "article" && item.locale === entry.locale
    );
    if (!article) {
      throw new Error("An article fixture is required");
    }
    const page = entryData(
      {
        ...entry,
        type: "page",
        blocks: [
          {
            type: "featured-articles",
            title: article.title,
            key: "selected",
            articleKeys: [article.key],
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
      { articles: { [article.key]: "37" }, assets: {}, categories: {} }
    );
    expect(page).toMatchObject({
      blocks: [{ articles: [37] }, { links: [{ url: article.path }] }],
    });
  });
});
