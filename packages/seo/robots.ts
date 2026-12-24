import type { Metadata } from "next";
import { draftMode } from "next/headers";

import { siteUrl } from "./site-url";

/** For pages only editors should see. */
export const privateRobots = { follow: false, index: false } as const;

/** Keeps an editor's preview out of search results. Undefined for published pages. */
export async function draftRobots(): Promise<Metadata["robots"]> {
  const { isEnabled } = await draftMode();
  return isEnabled ? { follow: true, index: false } : undefined;
}

export function robotsResponse(sitemapUrl: string): Response {
  return new Response(`User-agent: *\nAllow: /\nSitemap: ${sitemapUrl}\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

/** The `/robots.txt` response: every page may be crawled, and the sitemap lists them. */
export function robotsTxt(): Response {
  return robotsResponse(siteUrl("/sitemap.xml"));
}
