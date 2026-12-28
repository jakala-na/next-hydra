import type { ArticleTeaser } from "@repo/design-system/components/cms/article-card";
import type { Locale } from "@repo/i18n";
import { z } from "zod/v4";

import { graphql, readFragment } from "../../graphql";
import type { FragmentOf } from "../../graphql";
import { getImageCacheTags, getNodeCacheTag } from "../../lib/cache-tags";
import { toContentRoute } from "../../lib/content-route";

export const articleSummaryFragment = graphql(`
  fragment DrupalArticleSummary on NodeArticle {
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

function formatPublishedAt(value: string | undefined, locale: Locale) {
  if (value === undefined) {
    return;
  }

  return new Intl.DateTimeFormat(locale, {
    dateStyle: "long",
  }).format(new Date(value));
}

export function getArticleSummaryCacheTags(
  data: FragmentOf<typeof articleSummaryFragment>
) {
  const article = readFragment(articleSummaryFragment, data);
  return [getNodeCacheTag(article), ...getImageCacheTags(article.image)];
}

export function toArticleSummary(
  data: FragmentOf<typeof articleSummaryFragment>,
  locale: Locale
): ArticleTeaser | undefined {
  const article = readFragment(articleSummaryFragment, data);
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
