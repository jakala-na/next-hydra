import type { Locale } from "@repo/i18n";
import { pageAlternates } from "@repo/seo/alternates";
import { draftRobots } from "@repo/seo/robots";
import type { Metadata } from "next";

import { getPage } from "./page";

export async function getPageMetadata({
  homepagePath,
  locale,
  url,
}: {
  homepagePath: string;
  locale: Locale;
  url: string;
}): Promise<Metadata> {
  const data = await getPage(url, locale);
  const page = data?.page;
  if (!page) {
    return {};
  }
  const image = page.__typename === "Article" ? page.image : undefined;
  const requested = { locale, path: url };
  return {
    alternates: pageAlternates({
      contentLocale: locale,
      homepagePath,
      requested,
      translations: [requested],
    }),
    description: page.__typename === "Article" ? page.summary : undefined,
    openGraph: image?.url
      ? { images: [{ alt: image.description ?? "", url: image.url }] }
      : undefined,
    robots: await draftRobots(),
    title: page.title,
  };
}
