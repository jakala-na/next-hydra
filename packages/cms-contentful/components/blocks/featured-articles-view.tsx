import type { ArticleTeaser } from "@repo/design-system/components/cms/article-card";
import { ArticleCollection } from "@repo/design-system/components/cms/blocks/article-collection";
import type { Locale } from "@repo/i18n";
import type { Route } from "next";
import type { ComponentProps, ReactNode } from "react";

import type { ResultOf } from "../../graphql";
import type { Inspector } from "../../lib/utils/live-preview-helper";
import { imageProps } from "../image-props";
import type { FeaturedArticlesBlock } from "./featured-articles-fragment";

export interface FeaturedArticlesViewProps {
  data: ResultOf<typeof FeaturedArticlesBlock>;
  children: ReactNode;
  locale: Locale;
  readMoreLabel: string;
  livePreviewProps?: ComponentProps<
    typeof ArticleCollection
  >["livePreviewProps"];
}

export function FeaturedArticlesView({
  children,
  data,
  locale,
  localize,
  readMoreLabel,
  livePreviewProps,
  inspect,
}: FeaturedArticlesViewProps & {
  localize: (href: string) => string;
  inspect?: Inspector;
}) {
  const articles: ArticleTeaser[] = [];
  for (const article of data.articlesCollection?.items ?? []) {
    if (
      !article?.path ||
      !/^\/(?![\\/])/u.test(article.path) ||
      !article.title
    ) {
      continue;
    }
    const { id, publishedAt } = article.sys;
    articles.push({
      // SAFETY: The application-relative path resolves through the localized catch-all route.
      href: localize(article.path) as Route,
      id,
      image: imageProps(article.image),
      livePreviewProps: inspect
        ? {
            image: inspect(id, "image"),
            root: inspect(id, "title"),
            summary: inspect(id, "summary"),
            title: inspect(id, "title"),
          }
        : undefined,
      publishedAt: publishedAt
        ? new Intl.DateTimeFormat(locale, {
            dateStyle: "long",
            timeZone: "UTC",
          }).format(new Date(publishedAt))
        : undefined,
      summary: article.summary ?? "",
      title: article.title,
    });
  }
  return (
    <ArticleCollection
      articles={articles}
      description={children}
      title={data.title ?? ""}
      readMoreLabel={readMoreLabel}
      livePreviewProps={livePreviewProps}
    />
  );
}
