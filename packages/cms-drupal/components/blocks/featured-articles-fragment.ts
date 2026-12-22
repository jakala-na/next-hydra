import { graphql } from "../../graphql";
import { articleTeaserFragment } from "../pages/article-teaser-fragment";

export const DrupalFeaturedArticles = graphql(
  `
    fragment DrupalFeaturedArticles on ParagraphFeaturedArticle {
      id
      heading
      description
      articles {
        __typename
        ... on NodeArticle {
          id
          ...DrupalArticleTeaser
        }
      }
    }
  `,
  [articleTeaserFragment]
);
