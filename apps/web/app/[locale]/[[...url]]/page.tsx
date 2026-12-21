import { Page as CmsPage } from "@repo/cms/components/page";
import { getPageMetadata } from "@repo/cms/lib/page-metadata";
import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { draftMode } from "next/headers";
import { notFound } from "next/navigation";

import { env } from "@/env";
import { cmsMetadata } from "@/lib/cms-metadata";
import { resolveCmsPagePath } from "@/lib/cms-routing";
import { productionUrl } from "@/lib/production-url";

export const instant = false;

// Bound build-time CMS work. Newly published paths still render on demand.
export function generateStaticParams() {
  return [{ url: [] }];
}

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/[[...url]]">) {
  const { url, locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    return {};
  }
  const draft = await draftMode();
  if (draft.isEnabled) {
    return { robots: { index: false, follow: false } };
  }
  const path = resolveCmsPagePath(url, env.CMS_HOMEPAGE_SLUG);
  const page = await getPageMetadata(path, locale);
  if (!page) {
    return {};
  }
  return cmsMetadata(
    page,
    path,
    env.CMS_HOMEPAGE_SLUG,
    productionUrl(env.VERCEL_PROJECT_PRODUCTION_URL ?? env.NEXT_PUBLIC_WEB_URL)
  );
}

export default async function Page({
  params,
}: PageProps<"/[locale]/[[...url]]">) {
  const { url, locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  const urlStr = resolveCmsPagePath(url, env.CMS_HOMEPAGE_SLUG);
  return <CmsPage url={urlStr} locale={locale} />;
}
