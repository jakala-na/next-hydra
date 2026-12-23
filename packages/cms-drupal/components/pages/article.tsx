import type { ArticleTeaser } from "@repo/design-system/components/cms/article-card";
import { ArticlePage as ArticlePageView } from "@repo/design-system/components/cms/pages/article";
import type { Locale } from "@repo/i18n";
import type { ReactNode } from "react";
import { z } from "zod/v4";

import { graphql, readFragment } from "../../graphql";
import type { FragmentOf } from "../../graphql";
import { getImageCacheTags, getNodeCacheTag } from "../../lib/cache-tags";
import { toContentRoute } from "../../lib/content-route";

export const articleTeaserFragment = graphql(`
  fragment DrupalArticleTeaser on NodeArticle {
    id
    title
    summary
    path
    created {
      time
    }
    image {
      __typename
      ... on MediaImage {
        id
        mediaImage {
          url
          width
          height
          alt
        }
      }
    }
  }
`);

export const articlePageFragment = graphql(
  `
    fragment DrupalArticlePage on NodeArticle {
      __typename
      id
      body {
        processed
      }
      ...DrupalArticleTeaser
    }
  `,
  [articleTeaserFragment]
);

function formatPublishedAt(value: string | undefined, locale: Locale) {
  if (value === undefined) {
    return;
  }

  return new Intl.DateTimeFormat(locale, {
    dateStyle: "long",
  }).format(new Date(value));
}

export function getArticleTeaserCacheTags(
  data: FragmentOf<typeof articleTeaserFragment>
) {
  const article = readFragment(articleTeaserFragment, data);
  return [getNodeCacheTag(article), ...getImageCacheTags(article.image)];
}

export function toArticleTeaser(
  data: FragmentOf<typeof articleTeaserFragment>,
  locale: Locale
): ArticleTeaser | undefined {
  const article = readFragment(articleTeaserFragment, data);
  if (!article.path) {
    return;
  }

  const image =
    article.image.__typename === "MediaImage"
      ? {
          altText: article.image.mediaImage.alt ?? "",
          height: article.image.mediaImage.height,
          url: article.image.mediaImage.url,
          width: article.image.mediaImage.width,
        }
      : undefined;

  return {
    href: toContentRoute(article.path, locale),
    id: article.id,
    image,
    publishedAt: formatPublishedAt(
      z.string().safeParse(article.created.time).data,
      locale
    ),
    summary: article.summary,
    title: article.title,
  };
}

type ArticlePageProps = {
  additionalContent?: ReactNode;
  data: FragmentOf<typeof articlePageFragment>;
  locale: Locale;
};

export function ArticlePage({
  additionalContent,
  data,
  locale,
}: ArticlePageProps) {
  const article = readFragment(articlePageFragment, data);
  const teaser = toArticleTeaser(article, locale);
  if (!teaser) {
    return null;
  }

  const bodyHtml = z.string().safeParse(article.body.processed).data ?? "";

  return (
    <ArticlePageView
      additionalContent={additionalContent}
      body={
        <div
          // oxlint-disable-next-line react/no-danger -- Drupal returns filtered, processed HTML from an allowed text format.
          dangerouslySetInnerHTML={{ __html: bodyHtml }}
        />
      }
      image={teaser.image}
      publishedAt={teaser.publishedAt}
      summary={teaser.summary}
      title={teaser.title}
    />
  );
}

ArticlePage.fragment = articlePageFragment;
ArticlePage.getCacheTags = (data: ArticlePageProps["data"]) => {
  const article = readFragment(articlePageFragment, data);
  return getArticleTeaserCacheTags(article);
};
