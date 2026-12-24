import Image from "next/image";
import type { ReactNode } from "react";

import type { LivePreviewProps } from "../../../lib/types";
import type { ArticleImage } from "../article-card";

type ArticlePageProps = {
  livePreviewProps?: LivePreviewProps<["title", "summary", "body", "image"]>;
  additionalContent?: ReactNode;
  body: ReactNode;
  image?: ArticleImage;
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
            className="relative aspect-[16/9] overflow-hidden rounded-xl bg-muted"
          >
            <Image
              alt={image.altText}
              className="object-cover"
              fill
              preload
              sizes="(min-width: 1280px) 1152px, 100vw"
              src={image.url}
              unoptimized={image.unoptimized}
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
