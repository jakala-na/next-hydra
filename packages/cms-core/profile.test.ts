import { describe, expect, it } from "vitest";

import { defaultContent } from "./default-content";
import {
  installedContentModel,
  jsonSchema,
  ContentProfile,
  richTextHtml,
} from "./model";
import {
  localizeStarter,
  validateContentProfile,
  validateContentCategories,
} from "./profile";

describe("Portable CMS content", () => {
  const model = {
    ...installedContentModel(false),
    defaultLocale: "en-US",
    locales: ["en-US", "de-DE"] as const,
  };

  it("validates the portable editorial seed in multiple locales", () => {
    const profile = defaultContent({ ...model, locales: ["en-US", "de-DE"] });
    expect(validateContentProfile(profile, model).entries).toHaveLength(4);
    expect(jsonSchema(ContentProfile).$schema).toContain("2020-12");
  });

  it("selects starter translations and uses default copy only for unprovided locales", () => {
    const source = defaultContent({ ...model, locales: ["en-US", "fr-CA"] });
    const localized = localizeStarter(
      {
        ...source,
        assets: [
          {
            key: "cover",
            source: "cover.jpg",
            alt: { "en-US": "Cover", "fr-CA": "Couverture" },
          },
        ],
        announcements: source.model.locales.map((locale) => ({
          key: "notice",
          enabled: true,
          locale,
          message: locale,
          link: { label: "Home", url: "/" },
        })),
      },
      { ...model, defaultLocale: "fr-CA", locales: ["fr-CA", "de-DE"] }
    );
    expect(localized.assets[0]?.alt).toEqual({
      "fr-CA": "Couverture",
      "de-DE": "Cover",
    });
    expect(
      localized.announcements.map(({ locale, message }) => [locale, message])
    ).toEqual([
      ["fr-CA", "fr-CA"],
      ["de-DE", "en-US"],
    ]);
    for (const items of [localized.entries, localized.navigation]) {
      expect(new Set(items.map((item) => item.locale))).toEqual(
        new Set(localized.model.locales)
      );
    }
    expect(() => validateContentProfile(localized, model)).toThrow(
      "outside the workspace"
    );
  });

  it("validates the publication day before converting a timestamp to UTC", () => {
    const profile = defaultContent(model);
    const dated = (publishedAt: string) => ({
      ...profile,
      entries: profile.entries.map((entry) =>
        entry.type === "article" ? { ...entry, publishedAt } : entry
      ),
    });
    expect(() =>
      validateContentProfile(dated("2024-02-31T01:30:00Z"), model)
    ).toThrow("Invalid article publication date");
    const leapDay = dated("2024-02-29T23:30:00-08:00");
    expect(validateContentProfile(leapDay, model)).toEqual(leapDay);
    expect(() =>
      validateContentProfile(leapDay, { ...model, systemPublicationDate: true })
    ).toThrow("publishedAt");
  });

  it("rejects stored paths that web routing would change", () => {
    const profile = defaultContent(model);
    const entries = profile.entries.map((entry, i) =>
      i === 0 ? { ...entry, path: "/guides/" } : entry
    );
    expect(() =>
      validateContentProfile({ ...profile, entries }, model)
    ).toThrow("Invalid page path");
  });

  it("validates curated article links against the page locale and publication state", () => {
    const installed = {
      ...model,
      blockTypes: [...model.blockTypes, "featured-articles" as const],
    };
    const profile = defaultContent(installed, ({ hero, guides }) => [
      hero,
      guides,
    ]);
    const change = (articleKeys: string[]) => ({
      ...profile,
      entries: profile.entries.map((entry) =>
        entry.type === "page"
          ? {
              ...entry,
              blocks: [
                {
                  articleKeys,
                  key: "guides",
                  title: "Guides",
                  type: "featured-articles",
                },
              ],
            }
          : entry
      ),
    });
    expect(validateContentProfile(profile, installed)).toEqual(profile);
    expect(() => validateContentProfile(change(["home"]), installed)).toThrow(
      "Invalid featured article"
    );
    expect(() => validateContentProfile(change(["absent"]), installed)).toThrow(
      "Invalid featured article"
    );
    expect(() =>
      validateContentProfile(
        change(["maintenance-guide", "maintenance-guide"]),
        installed
      )
    ).toThrow("must be unique");
    expect(() =>
      validateContentProfile(
        {
          ...change(["maintenance-guide"]),
          entries: change(["maintenance-guide"]).entries.map((entry) =>
            entry.type === "article" ? { ...entry, published: false } : entry
          ),
        },
        installed
      )
    ).toThrow("Invalid featured article");
  });

  it("rejects dangling links, duplicate routes and absent translations", () => {
    const profile = defaultContent(model);
    const missing = {
      ...profile,
      navigation: [
        {
          items: [{ link: { entryKey: "absent", label: "Missing" } }],
          key: "main",
          locale: "en-US",
        },
      ],
    };
    expect(() => validateContentProfile(missing, model)).toThrow(
      "Unknown entry reference"
    );
    const duplicate = {
      ...profile,
      entries: profile.entries.map((entry) => ({ ...entry, path: "/" })),
    };
    expect(() => validateContentProfile(duplicate, model)).toThrow("routes");
    const source = defaultContent({ ...model, locales: ["en-US", "de-DE"] });
    const translated = {
      ...source,
      entries: source.entries.filter(
        (entry) => !(entry.key === "home" && entry.locale === "en-US")
      ),
    };
    expect(() => validateContentProfile(translated, model)).toThrow(
      "needs a default-locale entry"
    );
  });

  it("validates footer links and keeps the authored brand and copy", () => {
    const profile = defaultContent(model);
    const navigation = profile.navigation.map((menu) => ({
      ...menu,
      brandName: "North Coast",
      footerDescription: "Supplies for independent kitchens",
    }));
    const authored = validateContentProfile({ ...profile, navigation }, model);
    expect(authored.navigation).toEqual(navigation);

    const missing = navigation.map((menu) => ({
      ...menu,
      footerItems: [
        {
          children: [{ entryKey: "missing", label: "Contact" }],
          link: { entryKey: "home", label: "Home" },
        },
      ],
    }));
    expect(() =>
      validateContentProfile({ ...profile, navigation: missing }, model)
    ).toThrow("Unknown entry reference");
  });

  it("rejects a block the workspace cannot render", () => {
    const commercial = {
      ...installedContentModel(true),
      defaultLocale: model.defaultLocale,
      locales: model.locales,
    };
    const source = defaultContent(commercial);
    const profile = {
      ...source,
      entries: source.entries.map((entry) =>
        entry.type === "page"
          ? {
              ...entry,
              blocks: [
                {
                  categoryKey: "drinks",
                  key: "drinks",
                  limit: 3 as const,
                  title: "Drinks",
                  type: "product-collection" as const,
                },
              ],
            }
          : entry
      ),
    };
    expect(() => validateContentProfile(profile, model)).toThrow("absent");
    expect(() => {
      validateContentCategories(profile, []);
    }).toThrow("Unknown category source key");
    expect(() => {
      validateContentCategories(profile, ["drinks"]);
    }).not.toThrow();
  });

  it("escapes authored text while retaining semantic rich-text formatting", () => {
    expect(
      richTextHtml([
        {
          children: [{ marks: ["bold"], text: "Food & drink" }],
          level: 2,
          type: "heading",
        },
        {
          children: [{ text: '<script>alert("x")</script>' }],
          type: "paragraph",
        },
      ])
    ).toBe(
      "<h2><strong>Food &amp; drink</strong></h2><p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>"
    );
  });
});
