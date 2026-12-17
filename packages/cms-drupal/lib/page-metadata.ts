import { isPageRedirect, toNextMetadata } from "@drupal-canvas/headless-next";
import type { Locale } from "@repo/i18n";
import { pageAlternates } from "@repo/seo/alternates";
import { draftRobots, privateRobots } from "@repo/seo/robots";
import type { Metadata } from "next";

import { getCanvasPage, SITE_SHELL_PATH } from "./canvas-page";
import { toContentPath } from "./content-path";
import { fromDrupalLangcode, toDrupalPath } from "./locale";

/** The page's tags from Drupal, with links between the translations on this site. */
export async function getPageMetadata({
  homepagePath,
  locale,
  url,
}: {
  homepagePath: string;
  locale: Locale;
  url: string;
}): Promise<Metadata> {
  const page = await getCanvasPage(toDrupalPath(url, locale));
  if (!page || isPageRedirect(page) || !page.route.entity) {
    return {};
  }

  const metadata = toNextMetadata(page.head);
  if (url === SITE_SHELL_PATH) {
    return { ...metadata, robots: privateRobots };
  }

  const translations = page.route.translations.flatMap((translation) => {
    const language = fromDrupalLangcode(translation.langcode);
    return language && translation.translationAvailable && !translation.external
      ? { locale: language, path: toContentPath(translation.url) }
      : [];
  });
  return {
    ...metadata,
    alternates: pageAlternates({
      contentLocale: fromDrupalLangcode(page.route.entity.langcode),
      homepagePath,
      requested: { locale, path: url },
      translations,
    }),
    robots: await draftRobots(),
  };
}
