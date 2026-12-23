import type { Locale } from "@repo/i18n";
import { cache } from "react";

import { graphqlClient } from "../client";
import { landingPageQuery } from "../components/pages/landing-page-query";
import { cacheContent } from "./cache-tags";
import { getLivePreviewHash } from "./live-preview";
import { transformLocale } from "./utils/transform-locale";

const leadingSlashes = /^\/+/u;

async function readPage(url: string, locale: Locale, livePreviewHash?: string) {
  const response = await graphqlClient(livePreviewHash).query(
    landingPageQuery,
    {
      locale: transformLocale(locale),
      url,
    }
  );

  if (response.error) {
    throw new Error("Failed to load the Contentstack page", {
      cause: response.error,
    });
  }

  return response.data?.all_landing_page?.items?.[0];
}

async function publishedPage(url: string, locale: Locale) {
  "use cache";
  const pageData = await readPage(url, locale);
  const tags = cacheContent("landing_page", pageData, url);
  return { pageData, tags };
}

// Share one read between metadata and rendering within this request. Only
// published entries can cross requests, even if an editor reuses their token.
export const getLandingPage = cache(async (path: string, locale: Locale) => {
  // Catch-all params omit the leading slash used by Contentstack's URL field.
  const url = `/${path.replace(leadingSlashes, "")}`;
  const livePreviewHash = await getLivePreviewHash();
  if (livePreviewHash) {
    return {
      livePreviewHash,
      pageData: await readPage(url, locale, livePreviewHash),
      tags: undefined,
    };
  }
  return { livePreviewHash, ...(await publishedPage(url, locale)) };
});
