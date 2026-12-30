import { Page as CmsPage } from "@repo/cms/components/page";
import { getPageMetadata } from "@repo/cms/lib/page-metadata";
import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import type { Metadata, ParamMatching } from "next";
import { notFound } from "next/navigation";

import { resolveCmsPagePath } from "@/lib/cms-routing";

export const instant = false;
// A shared catch-all fallback can replay build-time CMS data after tag expiry.
// Keep the prerendered homepage and generate other paths on their first visit.
export const unstable_paramMatching = {
  url: "blocking",
} satisfies ParamMatching;
export const generateStaticParams = () => [{ url: [] }];

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/[[...url]]">): Promise<Metadata> {
  const { url, locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  return await getPageMetadata({
    locale,
    url: resolveCmsPagePath(url),
  });
}

export default async function Page({
  params,
}: PageProps<"/[locale]/[[...url]]">) {
  const { url, locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  return <CmsPage url={resolveCmsPagePath(url)} locale={locale} />;
}
