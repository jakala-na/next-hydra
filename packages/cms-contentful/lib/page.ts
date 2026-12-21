import type { Locale } from "@repo/i18n";
import { cacheLife, cacheTag } from "next/cache";
import { draftMode } from "next/headers";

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
  cacheLife("hours");
  cacheTag("contentful");
  return await load(path, locale, false);
}
export async function getPage(path: string, locale: Locale) {
  const { isEnabled } = await draftMode();
  return isEnabled
    ? await load(path, locale, true)
    : await published(path, locale);
}
