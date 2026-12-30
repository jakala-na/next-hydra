import type { ArticleTeaser } from "@repo/design-system/components/cms/article-card";
import type { Locale } from "@repo/i18n";

import { graphql, readFragment } from "../../graphql";
import type { FragmentOf } from "../../graphql";
import {
  articleSummaryFragment,
  getArticleSummaryCacheTags,
  toArticleSummary,
} from "./article-summary";

export const articleTeaserFragment = graphql(
  `
    fragment DrupalArticleTeaser on NodeArticle {
      ...DrupalArticleSummary
      image {
        __typename
        ... on MediaImage {
          mediaImage {
            variations(styles: [ARTICLE_CARD]) {
              url
              width
              height
            }
          }
        }
      }
    }
  `,
  [articleSummaryFragment]
);

export function getArticleTeaserCacheTags(
  data: FragmentOf<typeof articleTeaserFragment>
) {
  return getArticleSummaryCacheTags(readFragment(articleTeaserFragment, data));
}

export function toArticleTeaser(
  data: FragmentOf<typeof articleTeaserFragment>,
  locale: Locale
): ArticleTeaser | undefined {
  const article = readFragment(articleTeaserFragment, data);
  const summary = toArticleSummary(article, locale);
  const card =
    article.image.__typename === "MediaImage"
      ? article.image.mediaImage.variations?.[0]
      : undefined;
  return summary?.image && card
    ? {
        ...summary,
        image: {
          altText: summary.image.altText,
          height: card.height,
          url: card.url,
          width: card.width,
        },
      }
    : summary;
}
