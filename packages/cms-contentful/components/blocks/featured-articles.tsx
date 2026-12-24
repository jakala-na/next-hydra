import { getTranslations } from "@repo/i18n";

import { graphql } from "../../graphql";
import type { ResultOf } from "../../graphql";
import { PreviewFeaturedArticles } from "../live-preview";
import type { ComponentBaseProps } from "../types";
import { FeaturedArticlesView } from "./featured-articles-view";

const ArticleTeaserFields = graphql(`
  fragment ArticleTeaserFields on Article @_unmask {
    __typename
    sys {
      id
      publishedAt
    }
    path
    title
    summary
    image {
      __typename
      sys {
        id
      }
      url
      width
      height
      description
    }
  }
`);

export const FeaturedArticlesBlock = graphql(
  `
    fragment FeaturedArticlesBlock on FeaturedArticles @_unmask {
      __typename
      sys {
        id
      }
      title
      body {
        json
      }
      articlesCollection(limit: 3) {
        items {
          ...ArticleTeaserFields
        }
      }
    }
  `,
  [ArticleTeaserFields]
);

export async function FeaturedArticles({
  data,
  locale,
  localize,
  livePreviewHelper,
  renderRichText,
}: ComponentBaseProps<ResultOf<typeof FeaturedArticlesBlock>>) {
  const t = await getTranslations({ locale, namespace: "web.article" });
  const props = {
    data,
    livePreviewProps: livePreviewHelper?.getUIProps({
      articles: "articles",
      description: "body",
      title: "title",
    }),
    locale,
    readMoreLabel: t("readGuide"),
  };
  const body = renderRichText(data.body);
  return livePreviewHelper ? (
    <PreviewFeaturedArticles {...props}>{body}</PreviewFeaturedArticles>
  ) : (
    <FeaturedArticlesView {...props} localize={localize}>
      {body}
    </FeaturedArticlesView>
  );
}

FeaturedArticles.fragment = FeaturedArticlesBlock;
