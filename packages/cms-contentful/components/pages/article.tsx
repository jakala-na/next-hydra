import { graphql } from "../../graphql";
import { PreviewArticle } from "../live-preview";
import type { ComponentBaseProps } from "../types";
import { ArticleView } from "./article-view";
import type { ArticleViewProps } from "./article-view";

export const ArticleFields = graphql(`
  fragment ArticleFields on Article @_unmask {
    __typename
    sys {
      id
    }
    title
    path
    summary
    body {
      json
    }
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

export function Article({
  data,
  locale,
  livePreviewHelper,
  renderRichText,
}: ComponentBaseProps<ArticleViewProps["data"]>) {
  const body = renderRichText(data.body);
  if (livePreviewHelper) {
    const livePreviewProps = livePreviewHelper.getUIProps({
      body: "body",
      image: "image",
      summary: "summary",
      title: "title",
    });
    return (
      <PreviewArticle
        data={data}
        locale={locale}
        livePreviewProps={livePreviewProps}
      >
        {body}
      </PreviewArticle>
    );
  }
  return <ArticleView data={data}>{body}</ArticleView>;
}
