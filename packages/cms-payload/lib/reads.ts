import type { Locale } from "@repo/i18n";
import { defaultLocale } from "@repo/i18n/config";
import { cacheLife, cacheTag } from "next/cache";
import { draftMode, headers } from "next/headers";
import { cache } from "react";

import { getCms } from "../client";
import { contentTags, routeTag, settingsTag, latestTag } from "./cache-tags";
import { getContentScope } from "./scope";
import type { ContentScope } from "./scope";

export const previewUser = cache(async () => {
  const draft = await draftMode();
  if (!draft.isEnabled) {
    return null;
  }
  const cms = await getCms();
  const { user } = await cms.auth({ headers: await headers() });
  return user;
});

async function readPage(
  slug: string,
  locale: Locale,
  scope: ContentScope,
  user: Awaited<ReturnType<typeof previewUser>> = null
) {
  const cms = await getCms();
  const result = await cms.find({
    collection: "pages",
    context: scope.context,
    depth: 2,
    draft: Boolean(user),
    fallbackLocale: defaultLocale,
    limit: 1,
    locale,
    overrideAccess: false,
    user,
    where: { and: [scope.where, { slug: { equals: slug } }] },
  });
  return result.docs[0] ?? null;
}

function cachePublished(
  scope: string,
  data: unknown,
  selected?: readonly number[]
) {
  const tags = contentTags(scope, data, selected);
  if (!tags) {
    // Never retain a projection with incomplete reference coverage.
    cacheLife({ expire: 0, revalidate: 0, stale: 0 });
    return;
  }
  cacheLife("cms");
  cacheTag(...tags);
}

async function cachedPage(slug: string, locale: Locale, scope: ContentScope) {
  "use cache";
  const page = await readPage(slug, locale, scope);
  cachePublished(routeTag(slug === "home" ? "/" : `/${slug}`), page);
  return page;
}

export const getPage = cache(async (slug: string, locale: Locale) => {
  const scope = await getContentScope();
  const user = await previewUser();
  return user
    ? await readPage(slug, locale, scope, user)
    : await cachedPage(slug, locale, scope);
});

async function readSettings(
  locale: Locale,
  scope: ContentScope,
  user: Awaited<ReturnType<typeof previewUser>> = null
) {
  const cms = await getCms();
  const result = await cms.find({
    collection: "site-settings",
    context: scope.context,
    draft: Boolean(user),
    fallbackLocale: defaultLocale,
    limit: 1,
    locale,
    overrideAccess: false,
    user,
    where: { and: [scope.where, { name: { equals: "site" } }] },
  });
  return result.docs[0] ?? null;
}

async function cachedSettings(locale: Locale, scope: ContentScope) {
  "use cache";
  const settings = await readSettings(locale, scope);
  cachePublished(settingsTag, settings);
  return settings;
}

export const getSettings = cache(async (locale: Locale) => {
  const scope = await getContentScope();
  const user = await previewUser();
  return user
    ? await readSettings(locale, scope, user)
    : await cachedSettings(locale, scope);
});

export interface ArticleQuery {
  readonly ids?: readonly number[];
  readonly limit?: number;
}
async function readArticles(
  locale: Locale,
  query: ArticleQuery,
  scope: ContentScope,
  user: Awaited<ReturnType<typeof previewUser>> = null
) {
  if (query.ids?.length === 0) {
    return [];
  }
  const cms = await getCms();
  const result = await cms.find({
    collection: "pages",
    context: scope.context,
    depth: 1,
    draft: Boolean(user),
    fallbackLocale: defaultLocale,
    limit: query.ids
      ? query.ids.length
      : Math.min(24, Math.max(1, query.limit ?? 6)),
    locale,
    overrideAccess: false,
    sort: ["-publishedAt", "-createdAt"],
    user,
    where: {
      and: [
        scope.where,
        { kind: { equals: "article" } },
        ...(query.ids ? [{ id: { in: [...query.ids] } }] : []),
      ],
    },
  });
  return query.ids
    ? query.ids.flatMap((id) => result.docs.filter((doc) => doc.id === id))
    : result.docs;
}
async function cachedArticles(
  locale: Locale,
  query: ArticleQuery,
  scope: ContentScope
) {
  "use cache";
  const articles = await readArticles(locale, query, scope);
  cachePublished(
    query.ids ? "payload:selected" : latestTag,
    articles,
    query.ids
  );
  return articles;
}
export async function getArticles(locale: Locale, query: ArticleQuery) {
  const scope = await getContentScope();
  const user = await previewUser();
  return user
    ? await readArticles(locale, query, scope, user)
    : await cachedArticles(locale, query, scope);
}
