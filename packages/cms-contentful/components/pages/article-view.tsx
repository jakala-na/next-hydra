import { ArticlePage } from "@repo/design-system/components/cms/pages/article";
import type { ComponentProps, ReactNode } from "react";

import type { ResultOf } from "../../graphql";
import { imageProps } from "../image-props";
import type { ArticleFields } from "./article-fragment";

export interface ArticleViewProps {
  data: ResultOf<typeof ArticleFields>;
  children: ReactNode;
  livePreviewProps?: ComponentProps<typeof ArticlePage>["livePreviewProps"];
}

export function ArticleView({
  data,
  children,
  livePreviewProps,
}: ArticleViewProps) {
  return (
    <ArticlePage
      livePreviewProps={livePreviewProps}
      title={data.title ?? ""}
      summary={data.summary ?? ""}
      body={children}
      image={imageProps(data.image)}
    />
  );
}
