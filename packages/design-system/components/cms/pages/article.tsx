import type { ReactNode } from "react";

import type { LivePreviewProps } from "../../../lib/types";
import { CmsImage } from "../image";
import type { CmsImageData } from "../image";

type ArticlePageProps = {
  livePreviewProps?: LivePreviewProps<["title", "summary", "body", "image"]>;
  additionalContent?: ReactNode;
  body: ReactNode;
  image?: CmsImageData;
  publishedAt?: string;
  summary: string;
  title: string;
};

export function ArticlePage({
  livePreviewProps,
  additionalContent,
  body,
  image,
  publishedAt,
  summary,
  title,
}: ArticlePageProps) {
  const hasAdditionalContent = Boolean(additionalContent);
  return (
    <article {...livePreviewProps?.root} className="py-16 lg:py-24">
      <header className="container max-w-4xl space-y-6 text-center">
        {publishedAt ? (
          <p className="font-medium text-primary text-sm">{publishedAt}</p>
        ) : null}
        <h1
          {...livePreviewProps?.title}
          className="text-balance font-bold text-5xl tracking-tight lg:text-7xl"
        >
          {title}
        </h1>
        <p
          {...livePreviewProps?.summary}
          className="text-balance text-muted-foreground text-xl leading-relaxed lg:text-2xl"
        >
          {summary}
        </p>
      </header>

      {image ? (
        <div className="container my-12 max-w-6xl">
          <div
            {...livePreviewProps?.image}
            className="overflow-hidden rounded-xl bg-muted"
          >
            <CmsImage
              image={image}
              fallbackClassName="aspect-video"
              preload
              sizes="(min-width: 72rem) 68rem, (min-width: 64rem) calc(100vw - 4rem), (min-width: 48rem) calc(100vw - 3rem), calc(100vw - 2rem)"
            />
          </div>
        </div>
      ) : null}

      <div
        {...livePreviewProps?.body}
        className="prose prose-lg container max-w-3xl"
      >
        {body}
      </div>

      {hasAdditionalContent ? (
        <div className="mt-16">{additionalContent}</div>
      ) : null}
    </article>
  );
}
