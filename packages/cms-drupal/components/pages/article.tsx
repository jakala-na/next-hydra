import { ArticlePage as ArticlePageView } from "@repo/design-system/components/cms/pages/article";
import type { Locale } from "@repo/i18n";
import type { ReactNode } from "react";
import { z } from "zod/v4";

import { graphql, readFragment } from "../../graphql";
import type { FragmentOf } from "../../graphql";
import {
  articleSummaryFragment,
  getArticleSummaryCacheTags,
  toArticleSummary,
} from "./article-summary";

export const articlePageFragment = graphql(
  `
    fragment DrupalArticlePage on NodeArticle {
      __typename
      id
      body {
        processed
      }
      ...DrupalArticleSummary
    }
  `,
  [articleSummaryFragment]
);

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
  const summary = toArticleSummary(article, locale);
  if (!summary) {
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
      image={summary.image}
      publishedAt={summary.publishedAt}
      summary={summary.summary}
      title={summary.title}
    />
  );
}

ArticlePage.fragment = articlePageFragment;
ArticlePage.getCacheTags = (data: ArticlePageProps["data"]) => {
  const article = readFragment(articlePageFragment, data);
  return getArticleSummaryCacheTags(article);
};
