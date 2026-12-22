import { ArticleCard } from "@repo/design-system/components/cms/article-card";
import type { ArticleTeaser } from "@repo/design-system/components/cms/article-card";
import {
  Card,
  CardContent,
  CardFooter,
} from "@repo/design-system/components/ui/card";
import { cn } from "@repo/design-system/lib/utils";
import type { Locale } from "@repo/i18n";
import type { ReactElement } from "react";

import { canvasMediaKeys } from "../../canvas-keys";
import type { CanvasComponentProps } from "../../generated/canvas-component-props";
import { toContentRoute } from "../../lib/content-route";

const DIGITS_ONLY = /^\d+$/u;
const MILLISECONDS_PER_SECOND = 1000;

export type CanvasArticleCardProps = CanvasComponentProps<"article-card"> & {
  className?: string;
  locale?: Locale;
  readMoreLabel?: string;
};

type CanvasArticleReference = NonNullable<
  CanvasComponentProps<"article-card">["article"]
>;

export function CanvasArticleCardPlaceholder({
  className,
}: Pick<CanvasArticleCardProps, "className">) {
  return (
    <article className={cn("h-full", className)}>
      <Card className="h-full overflow-hidden border-dashed py-0 shadow-none">
        <div className="flex aspect-[16/10] items-center justify-center bg-muted">
          <p className="font-medium text-muted-foreground text-sm">
            Article card
          </p>
        </div>
        <CardContent className="flex flex-1 flex-col justify-center space-y-3 p-6">
          <h3 className="text-balance font-bold text-2xl">Select an article</h3>
          <p className="text-muted-foreground leading-relaxed">
            Choose an article in the component settings to preview its content.
          </p>
        </CardContent>
        <CardFooter className="p-6 pt-0">
          <span className="font-medium text-muted-foreground">
            Article link
          </span>
        </CardFooter>
      </Card>
    </article>
  );
}

function resolveDrupalMediaUrl(source: string): string {
  try {
    return new URL(source).toString();
  } catch {
    const siteUrl = canvasMediaKeys().CANVAS_SITE_URL;
    return siteUrl ? new URL(source, siteUrl).toString() : source;
  }
}

function formatPublishedAt(
  value: CanvasArticleReference["created"],
  locale: Locale
) {
  if (value === null || value === undefined) {
    return;
  }

  const text = value.toString();
  const date = new Date(
    DIGITS_ONLY.test(text) ? Number(text) * MILLISECONDS_PER_SECOND : text
  );
  if (Number.isNaN(date.valueOf())) {
    return;
  }

  return new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(date);
}

export function toCanvasArticleTeaser(
  article: CanvasArticleReference | null | undefined,
  locale: Locale
): ArticleTeaser | undefined {
  const title = article?.label?.trim();
  const summary = article?.field_summary?.trim();
  if (!(article && title && summary)) {
    return;
  }

  const path =
    article.__url?.trim() ||
    article.path?.trim() ||
    (article.id === null || article.id === undefined
      ? undefined
      : `/node/${article.id}`);
  if (!path) {
    return;
  }

  const sourceImage = article.field_image?.field_media_image;
  const image = sourceImage?.src
    ? {
        altText: sourceImage.alt ?? "",
        height: sourceImage.height ?? undefined,
        url: resolveDrupalMediaUrl(sourceImage.src),
        width: sourceImage.width ?? undefined,
      }
    : undefined;

  return {
    href: toContentRoute(path, locale),
    id: String(article.id ?? path),
    image,
    publishedAt: formatPublishedAt(article.created, locale),
    summary,
    title,
  };
}

export default function CanvasArticleCard({
  article,
  className,
  locale = "en-US",
  readMoreLabel,
}: CanvasArticleCardProps): ReactElement {
  if (!article) {
    return <CanvasArticleCardPlaceholder className={className} />;
  }

  const teaser = toCanvasArticleTeaser(article, locale);
  if (!teaser) {
    return <CanvasArticleCardPlaceholder className={className} />;
  }

  return (
    <ArticleCard
      article={teaser}
      className={className}
      readMoreLabel={readMoreLabel}
    />
  );
}
