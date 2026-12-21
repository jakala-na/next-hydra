import { getSitemapPages } from "@repo/cms/lib/sitemap";
import { routing } from "@repo/i18n/routing";
import type { MetadataRoute } from "next";
import { connection } from "next/server";

import { env } from "@/env";
import { cmsSitemap } from "@/lib/cms-metadata";
import { productionUrl } from "@/lib/production-url";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Avoid enumerating every CMS translation during the build.
  await connection();
  const pages = await Promise.all(routing.locales.map(getSitemapPages));
  return cmsSitemap(
    pages.flat(),
    env.CMS_HOMEPAGE_SLUG,
    productionUrl(env.VERCEL_PROJECT_PRODUCTION_URL ?? env.NEXT_PUBLIC_WEB_URL)
  );
}
