// @vitest-environment node

import { routing } from "@repo/i18n/routing";
import { describe, expect, it, vi } from "vitest";

import { searchCollections } from "./collections";
import { createCombinedSearchStateMapping } from "./combined-search-routing";
import { getCombinedSearchServerState } from "./combined-search-server";
import { contentCollection } from "./content-collection";
import type { ContentSearchHit, SearchBatch, SearchProvider } from "./contract";
import { toSearchResourceCardPresentation } from "./resource-card";

describe("composed Search collections", () => {
  it("displays publication dates in the reader’s locale and preserves editorial labels", () => {
    const locale = routing.defaultLocale;
    const display = (publishedAt: string) =>
      toSearchResourceCardPresentation(
        {
          contentCard: {
            id: "guide",
            title: "Guide",
            summary: "",
            path: "/guide",
            publishedAt,
          },
          objectID: "guide",
        },
        locale
      ).publishedAt;
    const label = display("2026-09-28T23:30:00-05:00");
    expect(label).toBe(display("2026-09-29"));
    expect(label).not.toBe(display("2026-09-28"));
    expect(label).not.toBe("2026-09-29");
    expect(display("Autumn edition")).toBe("Autumn edition");
  });

  it.each(routing.locales)(
    "keeps resource results in the visitor’s %s locale",
    (locale) => {
      const card = toSearchResourceCardPresentation(
        {
          contentCard: {
            id: "guide",
            path: "/resources/guide",
            summary: "",
            title: "Guide",
          },
          objectID: "guide",
        },
        locale
      );
      const localized = `/${locale}/resources/guide`;
      expect(card.href).toBe(
        locale === routing.defaultLocale ? "/resources/guide" : localized
      );
    }
  );

  it.each(["/", "/guides/été"])(
    "passes the decoded CMS path %s to the supplied link builder",
    (path) => {
      const hit = {
        contentCard: { id: "page", path, summary: "", title: "Guide" },
        objectID: "page",
      };
      const content = vi.fn<(value: ContentSearchHit) => "/destination">(
        () => "/destination"
      );
      const result = contentCollection.autocomplete(hit, {
        content,
        product: vi.fn<() => string>(),
      });
      expect(content).toHaveBeenCalledExactlyOnceWith(hit);
      expect(result.href).toBe("/destination");
    }
  );

  it("sends the query to each installed collection and paginates a single collection", async () => {
    const received: SearchBatch[] = [];
    const provider: SearchProvider = {
      // oxlint-disable-next-line eslint/require-await -- This faithful provider records transport requests and returns a deterministic empty result page.
      search: async (batch) => {
        received.push(batch);
        return {
          results: batch.map(({ indexName, params }) => ({
            hits: [],
            hitsPerPage: params.hitsPerPage ?? 6,
            index: indexName,
            nbHits: 24,
            nbPages: 4,
            page: params.page ?? 0,
            processingTimeMS: 1,
            query: params.query ?? "",
          })),
        };
      },
    };
    await getCombinedSearchServerState({
      audience: { locale: routing.defaultLocale },
      provider,
      routeState: { page: "2", q: "guide" },
      tab: "all",
    });
    expect(received).toHaveLength(1);
    expect(
      received[0]?.map(({ indexName, params }) => ({
        indexName,
        page: params.page ?? 0,
        query: params.query,
      }))
    ).toEqual(
      searchCollections.map(({ indexName }) => ({
        indexName,
        page: searchCollections.length === 1 ? 1 : 0,
        query: "guide",
      }))
    );
  });

  it("preserves the query and only paginates All for a single collection", () => {
    const mapping = createCombinedSearchStateMapping("all");
    const state = mapping.routeToState({ page: "3", q: "guide" });
    const route = mapping.stateToRoute(state);
    expect(route.q).toBe("guide");
    expect(route.page).toBe(searchCollections.length === 1 ? 3 : undefined);
  });
});
