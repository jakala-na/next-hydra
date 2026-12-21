import type { Locale } from "@repo/i18n";
import { getPathname } from "@repo/i18n/navigation";
import { routing } from "@repo/i18n/routing";
import type { Metadata, MetadataRoute } from "next";

import { resolveCmsPagePath } from "./cms-routing";

type CmsMetadata = {
  locale: Locale;
  metadata: Metadata;
  translations: Partial<Record<Locale, string>>;
};

const edgeSlashes = /^\/+|\/+$/gu;

function publicPath(path: string, homepage: string) {
  const normalized = `/${path.replace(edgeSlashes, "")}`;
  return normalized === resolveCmsPagePath(undefined, homepage)
    ? "/"
    : normalized;
}

function publicUrl(path: string, locale: Locale, origin: URL) {
  return new URL(getPathname({ href: path, locale }), origin).href;
}

export function cmsMetadata(
  page: CmsMetadata,
  path: string,
  homepage: string,
  origin: URL
): Metadata {
  const current = publicPath(path, homepage);
  const languages: Record<string, string> = {};
  for (const locale of routing.locales) {
    const translated = page.translations[locale];
    if (translated) {
      languages[locale] = publicUrl(
        current === "/" ? "/" : publicPath(translated, homepage),
        locale,
        origin
      );
    }
  }
  const defaultPath = languages[routing.defaultLocale];
  if (current === "/" && defaultPath) {
    languages["x-default"] = defaultPath;
  }
  const canonical =
    languages[page.locale] ?? publicUrl(current, page.locale, origin);
  return {
    ...page.metadata,
    alternates: { canonical, languages },
    openGraph: { ...page.metadata.openGraph, url: canonical },
  };
}

export function cmsSitemap(
  pages: { locale: Locale; path: string; updated?: string }[],
  homepage: string,
  origin: URL
): MetadataRoute.Sitemap {
  const urls = new Map<string, MetadataRoute.Sitemap[number]>();
  for (const { locale, path, updated } of pages) {
    if (!path || /^(?:[a-z]+:|\/\/)|[\\?#]/iu.test(path)) {
      continue;
    }
    const url = publicUrl(publicPath(path, homepage), locale, origin);
    urls.set(url, { url, lastModified: updated });
  }
  return [...urls.values()];
}
