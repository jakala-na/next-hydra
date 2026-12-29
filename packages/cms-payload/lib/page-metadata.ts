import type { Locale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { pageAlternates } from "@repo/seo/alternates";
import { draftRobots } from "@repo/seo/robots";
import type { Metadata } from "next";

import { contentScopes } from "../extensions";
import { keys } from "../keys";
import { imageProps } from "./media";
import { pagePath } from "./paths";
import { getPage } from "./reads";
import { getContentScope, scopedLink } from "./scope";

export async function getPageMetadata({
  locale,
  url,
}: {
  locale: Locale;
  url: string;
}): Promise<Metadata> {
  const page = await getPage(url.slice(1) || "home", locale);
  if (!page) {
    return {};
  }
  const scope = await getContentScope();
  const pathname = pagePath(page.slug);
  const site = (await contentScopes[0]?.canonical(scope, pathname)) ?? scope;
  const path = scopedLink(pathname, site);
  const requested = { locale, origin: site.publicOrigin, path };
  const image = imageProps(page.image, scope);
  return {
    metadataBase: new URL(scope.publicOrigin ?? keys().PAYLOAD_PUBLIC_URL),
    alternates: pageAlternates({
      contentLocale: locale,
      requested,
      // Publication is locale-specific, even when localized fields fall back.
      translations: await Promise.all(
        routing.locales.map(async (translation) =>
          (await getPage(page.slug, translation))
            ? { locale: translation, origin: site.publicOrigin, path }
            : null
        )
      ).then((pages) => pages.filter((entry) => entry !== null)),
    }),
    description: page.seo?.description?.trim() || page.summary || undefined,
    openGraph: image
      ? { images: [{ alt: image.altText, url: image.url }] }
      : undefined,
    robots: await draftRobots(),
    title: page.seo?.title?.trim() || page.title,
  };
}
