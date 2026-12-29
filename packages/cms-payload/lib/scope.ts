import { locales } from "@repo/i18n/config";
import type { Where, RequestContext } from "payload";
import { cache } from "react";

import { contentScopes } from "../extensions";

export interface ContentScope {
  key: string;
  where: Where;
  context: RequestContext;
  pathPrefix: string;
  /** Registered brand origin; the ordinary site uses the shared SEO origin. */
  publicOrigin?: string;
  unoptimizedLocalMedia?: boolean;
}

export type CanonicalSite = (
  path: string
) => Pick<ContentScope, "publicOrigin" | "pathPrefix"> | undefined;

export interface ScopeResolver {
  current: () => Promise<ContentScope>;
  canonical: (
    scope: ContentScope,
    path: string
  ) => Promise<ReturnType<CanonicalSite>>;
  sitemapUrl: () => Promise<string>;
  sitemap: () => Promise<{ scope: ContentScope; canonical: CanonicalSite }[]>;
}

export const getContentScope = cache(async (): Promise<ContentScope> => {
  const [resolver] = contentScopes;
  return resolver
    ? await resolver.current()
    : { context: {}, key: "site", pathPrefix: "", where: {} };
});

export function scopedLink(
  href: string,
  scope: Pick<ContentScope, "pathPrefix">
): string {
  if (!scope.pathPrefix || !href.startsWith("/") || href.startsWith("//")) {
    return href;
  }
  const locale = locales.find(
    (value) => href === `/${value}` || href.startsWith(`/${value}/`)
  );
  return locale
    ? `/${locale}${scope.pathPrefix}${href.slice(locale.length + 1)}`
    : `${scope.pathPrefix}${href}`;
}
