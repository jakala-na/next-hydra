import { resolveCmsPagePath } from "@repo/cms-core/routing";
import { Page as CmsPage } from "@repo/cms/components/page";
import { getPageMetadata } from "@repo/cms/lib/page-metadata";
import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { env } from "@/env";

export const instant = false;
export const generateStaticParams = () => [{ url: [] }];

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/[[...url]]">): Promise<Metadata> {
  const { url, locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  return await getPageMetadata({
    homepagePath: resolveCmsPagePath(undefined, env.CMS_HOMEPAGE_SLUG),
    locale,
    url: resolveCmsPagePath(url, env.CMS_HOMEPAGE_SLUG),
  });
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
