import {
  Card,
  CardContent,
  CardFooter,
} from "@repo/design-system/components/ui/card";
import { cn } from "@repo/design-system/lib/utils";
import { ArrowRight } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import type { LivePreviewProps } from "../../lib/types";
import { CmsImage } from "./image";
import type { CmsImageData } from "./image";

export type ArticleImage = CmsImageData;

export type ArticleTeaser = {
  href: Route | URL;
  id: string;
  image?: ArticleImage;
  publishedAt?: string;
  livePreviewProps?: LivePreviewProps<["image", "summary", "title"]>;
  summary: string;
  title: string;
};

type ArticleCardProps = {
  article: ArticleTeaser;
  className?: string;
  layout?: "grid" | "row";
  readMoreLabel?: string;
};

// Match ArticleCollectionLayout's container, gutters and 1/2/3-column grid.
const gridSizes =
  "(min-width: 96rem) 29.34rem, (min-width: 80rem) 24rem, (min-width: 64rem) 18.67rem, (min-width: 48rem) 21.5rem, (min-width: 40rem) 38rem, calc(100vw - 2rem)";

export function ArticleCard({
  article,
  className,
  layout = "grid",
  readMoreLabel = "Read guide",
}: ArticleCardProps) {
  return (
    <article
      {...article.livePreviewProps?.root}
      className={cn("h-full", className)}
    >
      <Card
        className={cn(
          "group h-full overflow-hidden py-0 transition-all duration-300 hover:shadow-lg",
          layout === "row" &&
            article.image !== undefined &&
            "sm:grid sm:grid-cols-[14rem_minmax(0,1fr)] sm:grid-rows-[1fr_auto]",
          layout === "row" &&
            article.image === undefined &&
            "sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
        )}
      >
        {article.image ? (
          <div
            className={cn(
              "overflow-hidden bg-muted",
              layout === "row" && "sm:row-span-2 sm:self-center"
            )}
          >
            <CmsImage
              image={article.image}
              livePreviewProps={article.livePreviewProps?.image}
              className="transition-transform duration-300 group-hover:scale-105"
              fallbackClassName="aspect-[16/10]"
              sizes={
                layout === "row"
                  ? "(min-width: 40rem) 14rem, calc(100vw - 2rem)"
                  : gridSizes
              }
            />
          </div>
        ) : null}
        <CardContent className="flex-1 space-y-4 p-6">
          {article.publishedAt ? (
            <p className="font-medium text-primary text-sm">
              {article.publishedAt}
            </p>
          ) : null}
          <h3
            {...article.livePreviewProps?.title}
            className="text-balance font-bold text-2xl"
          >
            {article.title}
          </h3>
          <p
            {...article.livePreviewProps?.summary}
            className="text-muted-foreground leading-relaxed"
          >
            {article.summary}
          </p>
        </CardContent>
        <CardFooter className={cn("p-6 pt-0", layout === "row" && "sm:pt-6")}>
          <Link
            className="inline-flex items-center gap-2 font-medium text-primary"
            href={article.href}
          >
            {readMoreLabel}
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </Link>
        </CardFooter>
      </Card>
    </article>
  );
}

export type { ArticleCardProps };
