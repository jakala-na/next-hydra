import { getPathname } from "@repo/i18n/navigation";
import { routing } from "@repo/i18n/routing";
import { describe, expect, it } from "vitest";

import {
  createContentIndexingHandoff,
  createDrupalSearchProjection,
} from "./search";

describe(createDrupalSearchProjection, () => {
  it("provides the Drupal Search API handoff for the provisioned index", () => {
    const handoff = createContentIndexingHandoff("acceptance--content");
    const instructions = handoff.tasks
      .map((task) =>
        [
          task.detail,
          ...("commands" in task ? (task.commands ?? []) : []),
        ].join("\n")
      )
      .join("\n");

    expect(instructions).toContain(
      'ALGOLIA_CONTENT_INDEX_NAME="acceptance--content"'
    );
    expect(instructions).toContain("drush search-api:rebuild-tracker content");
    expect(instructions).toContain("drush search-api:index content");
    expect(instructions).toContain("New Content saves are indexed directly");
    expect(instructions).toContain("Drupal cron");
  });

  it("describes Drupal Search API's flat Content index", () => {
    const projection = createDrupalSearchProjection("acceptance--content");

    expect({
      filters: projection.filters({ locale: "pt-PT" }),
      indexName: projection.indexName({ locale: "pt-PT" }),
      searchableFields: projection.searchableAttributes(["en-US", "pt-PT"]),
    }).toEqual({
      filters: [{ attribute: "search_api_language", values: ["pt-pt"] }],
      indexName: "acceptance--content",
      searchableFields: [
        { attribute: "title", ordered: true },
        { attribute: "summary", ordered: false },
      ],
    });
  });

  it("normalizes a Drupal Search API record at the CMS boundary", () => {
    const projection = createDrupalSearchProjection("acceptance--content");
    const record = {
      content_type: "article",
      id: "217995f4-bf92-49e5-9785-49d92a5e4256",
      objectID: "entity:node/7:en",
      path: "https://cms.example.com/articles/compact-excavator?preview=0",
      summary: "A guide to compact equipment",
      title: "Choosing a compact excavator",
    };

    expect(projection.toContentSearchHit(record, { locale: "en-US" })).toEqual({
      contentCard: {
        contentType: "article",
        id: "217995f4-bf92-49e5-9785-49d92a5e4256",
        path: "/articles/compact-excavator",
        summary: "A guide to compact equipment",
        title: "Choosing a compact excavator",
      },
      objectID: "entity:node/7:en",
    });
  });

  it("accepts Content without a summary", () => {
    const projection = createDrupalSearchProjection("acceptance--content");
    const record = {
      content_type: "landing_page",
      id: "2f08ddbd-32d8-4097-8941-5691240bd36a",
      objectID: "entity:node/8:en",
      path: "/collection",
      title: "Collection",
    };

    expect(
      projection.toContentSearchHit(record, { locale: "en-US" })
    ).toMatchObject({ contentCard: { summary: "" } });
  });

  it("localizes indexed Content paths exactly once", ({ skip }) => {
    const locale = routing.locales.find(
      (candidate) => candidate !== routing.defaultLocale
    );
    if (locale === undefined) {
      skip("This workspace has one locale");
      return;
    }
    const prefix = `/${locale}`;
    const projection = createDrupalSearchProjection("acceptance--content");
    const paths = [
      [`${prefix}/homepage`, `${prefix}/homepage`],
      [`${prefix.toLowerCase()}/guides`, `${prefix}/guides`],
      [
        `https://cms.example.com${prefix}/homepage?preview=0#intro`,
        `${prefix}/homepage`,
      ],
      ["/homepage", `${prefix}/homepage`],
      [prefix, prefix],
      [`${prefix}?preview=0#intro`, prefix],
      [`${prefix}/guides/%C3%A9t%C3%A9`, `${prefix}/guides/été`],
      [`${prefix}-guide`, `${prefix}${prefix}-guide`],
    ];
    const resolved = paths.map(([path]) => {
      const record = {
        content_type: "landing_page",
        id: "2f08ddbd-32d8-4097-8941-5691240bd36a",
        objectID: "entity:node/8:fr",
        path,
        title: "Accueil",
      };
      const hit = projection.toContentSearchHit(record, { locale });
      return [path, getPathname({ href: hit.contentCard.path, locale })];
    });

    expect(resolved).toEqual(paths);
  });
});
