import { ArticlePage as ArticlePageView } from "@repo/design-system/components/cms/pages/article";
import type { Locale } from "@repo/i18n";
import { notFound } from "next/navigation";
import { cache } from "react";

import { graphqlClient } from "../../client";
import { graphql } from "../../graphql";
import { cacheContent } from "../../lib/cache-tags";
import { getLivePreviewHash } from "../../lib/live-preview";
import { renderRichText } from "../../lib/utils/rich-text-utils";
import { transformLocale } from "../../lib/utils/transform-locale";

const query = graphql(`
  query ContentArticle($url: String!, $locale: String!) {
    all_article(
      locale: $locale
      fallback_locale: true
      limit: 1
      where: { url: $url }
    ) {
      items {
        title
        summary
        body {
          json
        }
        image_alt
        imageConnection {
          edges {
            node {
              __typename
              system {
                uid
              }
              url
              dimension {
                width
                height
              }
            }
          }
        }
        system {
          uid
          locale
        }
      }
    }
  }
`);

async function load(url: string, locale: Locale, preview?: string) {
  const result = await graphqlClient(preview).query(query, {
    locale: transformLocale(locale),
    url,
  });
  if (result.error) {
    throw result.error;
  }
  return result.data?.all_article?.items?.[0];
}
async function cached(url: string, locale: Locale) {
  "use cache";
  const article = await load(url, locale);
  cacheContent("article", article);
  return article;
}
export const getArticle = cache(async (url: string, locale: Locale) => {
  const hash = await getLivePreviewHash();
  return hash ? await load(url, locale, hash) : await cached(url, locale);
});
export async function ArticlePage({
  url,
  locale,
}: {
  url: string;
  locale: Locale;
}) {
  const article = await getArticle(url, locale);
  if (!article) {
    notFound();
  }
  const image = article.imageConnection?.edges?.[0]?.node;
  return (
    <ArticlePageView
      body={renderRichText(article.body?.json)}
      image={
        image?.url
          ? {
              altText: article.image_alt ?? "",
              height: image.dimension?.height ?? undefined,
              url: image.url,
              width: image.dimension?.width ?? undefined,
            }
          : undefined
      }
      summary={article.summary ?? ""}
      title={article.title ?? ""}
    />
  );
}
