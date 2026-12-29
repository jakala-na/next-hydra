/* oxlint-disable no-await-in-loop -- Each response determines the next cursor. */
import { locales } from "@repo/i18n/config";
import type { SitemapPage } from "@repo/seo/sitemap";
import { cacheLife, cacheTag } from "next/cache";

import { getCms } from "../client";
import { contentScopes } from "../extensions";
import { contentTag, pagePath } from "./paths";
import { getContentScope, scopedLink } from "./scope";
import type { ContentScope } from "./scope";

async function publishedPages(scope: ContentScope): Promise<SitemapPage[]> {
  "use cache";
  cacheLife("cms");
  cacheTag(contentTag, "sitemap", "pages");
  const cms = await getCms();
  const pages: SitemapPage[] = [];
  for (const locale of locales) {
    let lastId = 0;
    let more = true;
    while (more) {
      const result = await cms.find({
        collection: "pages",
        context: scope.context,
        depth: 0,
        draft: false,
        fallbackLocale: false,
        limit: 100,
        locale,
        overrideAccess: false,
        sort: "id",
        user: null,
        where: { and: [scope.where, { id: { greater_than: lastId } }] },
      });
      for (const page of result.docs) {
        lastId = page.id;
        pages.push({
          id: `${scope.key}:${page.id}`,
          lastModified: page.updatedAt,
          locale,
          path: pagePath(page.slug),
        });
      }
      more = result.hasNextPage;
    }
  }
  return pages;
}

export async function getSitemapPages(): Promise<SitemapPage[]> {
  const [resolver] = contentScopes;
  if (!resolver) {
    return await publishedPages(await getContentScope());
  }
  const scopes = await resolver.sitemap();
  const results = await Promise.all(
    scopes.map(async ({ scope, canonical }) => {
      const pages = await publishedPages(scope);
      return pages.flatMap((page) => {
        const site = canonical(page.path);
        return site
          ? [
              {
                ...page,
                origin: site.publicOrigin,
                path: scopedLink(page.path, site),
              },
            ]
          : [];
      });
    })
  );
  return results.flat();
}
