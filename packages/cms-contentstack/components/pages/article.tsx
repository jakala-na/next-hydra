import { ArticlePage as ArticlePageView } from "@repo/design-system/components/cms/pages/article";
import type { Locale } from "@repo/i18n";
import { draftMode, headers } from "next/headers";
import { notFound } from "next/navigation";

import { graphqlClient } from "../../client";
import { graphql } from "../../graphql";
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
              url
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
    url,
    locale: transformLocale(locale),
  });
  if (result.error) {
    throw result.error;
  }
  return result.data?.all_article?.items?.[0];
}
async function cached(url: string, locale: Locale) {
  "use cache";
  return await load(url, locale);
}
export async function getArticle(url: string, locale: Locale) {
  const { isEnabled } = await draftMode();
  if (!isEnabled) {
    return await cached(url, locale);
  }
  const requestHeaders = await headers();
  return await load(url, locale, requestHeaders.get("x-live-preview") ?? "");
}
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
  const image = article.imageConnection?.edges?.[0]?.node?.url;
  return (
    <ArticlePageView
      body={renderRichText(article.body?.json)}
      image={
        image ? { altText: article.image_alt ?? "", url: image } : undefined
      }
      summary={article.summary ?? ""}
      title={article.title ?? ""}
    />
  );
}
