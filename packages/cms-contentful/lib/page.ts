import type { Locale } from "@repo/i18n";
import { draftMode } from "next/headers";
import { cache } from "react";

import { cacheContent } from "./cache-tags";
import { query } from "./client";
import { resolveEntry } from "./content";
import { pageQuery, referencesQuery } from "./page-query";
import { loadReferences } from "./references";

async function load(path: string, locale: Locale, preview: boolean) {
  const page = resolveEntry(
    await query(pageQuery, { locale, path, preview }, preview)
  );
  if (!page) {
    return;
  }
  const references = await loadReferences(
    page,
    async ({ entries, assets }) =>
      await query(
        referencesQuery,
        {
          assets,
          entries,
          hasAssets: assets.length > 0,
          hasEntries: entries.length > 0,
          locale,
          preview,
        },
        preview
      )
  );
  return { page, references };
}
async function published(path: string, locale: Locale) {
  "use cache";
  const data = await load(path, locale, false);
  const tags = cacheContent("contentful:pages", data, path);
  return data && { ...data, tags };
}
export const getPage = cache(async (path: string, locale: Locale) => {
  const { isEnabled } = await draftMode();
  if (!isEnabled) {
    return await published(path, locale);
  }
  const data = await load(path, locale, true);
  return data && { ...data, tags: undefined };
});
