import { graphql } from "../../graphql";
import { articleTeaserFragment } from "./article-teaser-fragment";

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
