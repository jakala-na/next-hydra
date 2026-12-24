import type { ArticleTeaser } from "@repo/design-system/components/cms/article-card";
import { ArticleCollection } from "@repo/design-system/components/cms/blocks/article-collection";
import { HeroSection } from "@repo/design-system/components/cms/blocks/hero-section";
import { getTranslations } from "@repo/i18n";
import type { Locale } from "@repo/i18n";
import type { Route } from "next";
import { z } from "zod";

import { formatArticleDate } from "../../lib/article-date";
import { imageProps } from "../../lib/media";
import { contentPath, localizeLink } from "../../lib/paths";
import { getArticles } from "../../lib/reads";
import { getContentScope, scopedLink } from "../../lib/scope";
import type { ContentScope } from "../../lib/scope";
import type { Page } from "../../payload-types";
import { ContentRichText } from "../rich-text";

export interface BlockProps {
  readonly block: NonNullable<Page["blocks"]>[number];
  readonly locale: Locale;
}
export async function hero({ block, locale }: BlockProps) {
  if (block.blockType !== "hero") {
    return null;
  }
  const scope = await getContentScope();
  return (
    <HeroSection
      title={block.title}
      tagline={block.tagline ?? undefined}
      description={block.description}
      image={imageProps(
        block.image,
        scope.pathPrefix,
        scope.unoptimizedLocalMedia
      )}
      ctaLinks={(block.links ?? []).map((link) => ({
        ...link,
        url: scopedLink(localizeLink(link.url, locale), scope),
      }))}
    />
  );
}
export function richText({ block, locale }: BlockProps) {
  return block.blockType === "richText" ? (
    <section className="prose container py-12">
      <ContentRichText data={block.content} locale={locale} />
    </section>
  ) : null;
}
function articleTeaser(
  article: Page,
  locale: Locale,
  scope: ContentScope
): ArticleTeaser {
  // SAFETY: contentPath validates the locale and slug and produces an application-relative CMS route.
  const href = scopedLink(contentPath(article.slug, locale), scope) as Route;
  return {
    href,
    id: String(article.id),
    image: imageProps(
      article.image,
      scope.pathPrefix,
      scope.unoptimizedLocalMedia
    ),
    publishedAt: formatArticleDate(article.publishedAt, locale),
    summary: article.summary ?? "",
    title: article.title,
  };
}
export async function featuredArticles({ block, locale }: BlockProps) {
  if (block.blockType !== "featuredArticles") {
    return null;
  }
  const ids = block.articles.map((article) => {
    const populated = z.object({ id: z.number().int() }).safeParse(article);
    return populated.success
      ? populated.data.id
      : z.number().int().parse(article);
  });
  const articles = await getArticles(locale, { ids });
  const scope = await getContentScope();
  const t = await getTranslations({ locale, namespace: "web.article" });
  return (
    <ArticleCollection
      title={block.title}
      description={block.description}
      readMoreLabel={t("readGuide")}
      articles={articles.map((article) =>
        articleTeaser(article, locale, scope)
      )}
    />
  );
}
export async function latestArticles({ block, locale }: BlockProps) {
  if (block.blockType !== "latestArticles") {
    return null;
  }
  const articles = await getArticles(locale, { limit: block.limit });
  const scope = await getContentScope();
  const t = await getTranslations({ locale, namespace: "web.article" });
  return (
    <ArticleCollection
      title={block.title}
      description={block.description}
      readMoreLabel={t("readGuide")}
      articles={articles.map((article) =>
        articleTeaser(article, locale, scope)
      )}
    />
  );
}
