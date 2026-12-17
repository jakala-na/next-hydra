import type { Locale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { pageAlternates } from "@repo/seo/alternates";
import { draftRobots } from "@repo/seo/robots";
import type { Metadata } from "next";

import { getArticle } from "../components/pages/article";
import { getLandingPage } from "../components/pages/landing-page";
import { getSitemapPages } from "./sitemap";
import { transformLocale } from "./utils/transform-locale";

/** The tags for the entry at a URL: what editors set for search engines, or the entry's own content. */
async function getEntry(url: string, locale: Locale) {
  const { entry: landingPage } = await getLandingPage(url, locale);
  if (landingPage) {
    return {
      metadata: {
        description: landingPage.seo_description || undefined,
        title:
          landingPage.seo_title ||
          landingPage.display_title ||
          landingPage.title,
      },
      system: landingPage.system,
    };
  }

  const article = await getArticle(url, locale);
  if (!article) {
    return;
  }
  const image = article.imageConnection?.edges?.[0]?.node?.url;
  return {
    metadata: {
      description: article.summary,
      openGraph: image
        ? { images: [{ alt: article.image_alt ?? "", url: image }] }
        : undefined,
      title: article.title,
    },
    system: article.system,
  };
}

export async function getPageMetadata({
  homepagePath,
  locale,
  url,
}: {
  homepagePath: string;
  locale: Locale;
  url: string;
}): Promise<Metadata> {
  const entry = await getEntry(url, locale);
  if (!entry) {
    return {};
  }

  const { metadata, system } = entry;
  const pages = await getSitemapPages();
  return {
    ...metadata,
    alternates: pageAlternates({
      contentLocale: routing.locales.find(
        (candidate) => transformLocale(candidate) === system?.locale
      ),
      homepagePath,
      requested: { locale, path: url },
      translations: pages.filter(({ id }) => id === system?.uid),
    }),
    robots: await draftRobots(),
  };
}
