import { getSitemapPages } from "@repo/cms/lib/sitemap";
import { resolveCmsPagePath } from "@repo/cms-core/routing";
import { buildSitemap } from "@repo/seo/sitemap";
import type { SitemapPage } from "@repo/seo/sitemap";
import type { MetadataRoute } from "next";
import { connection } from "next/server";

import { env } from "@/env";
/*{% echo imports %}*/

const pageLists: readonly (() => Promise<SitemapPage[]>)[] = [
  getSitemapPages,
  /*{% echo slots.pages %}*/
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const pages = await Promise.all(
    pageLists.map(async (listPages) => await listPages())
  );
  return buildSitemap(
    pages.flat(),
    resolveCmsPagePath(undefined, env.CMS_HOMEPAGE_SLUG)
  );
}
