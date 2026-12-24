import { ArticlePage } from "@repo/design-system/components/cms/pages/article";
import type { Locale } from "@repo/i18n";
import { notFound } from "next/navigation";

import { formatArticleDate } from "../lib/article-date";
import { imageProps } from "../lib/media";
import { getPage } from "../lib/reads";
import { getContentScope } from "../lib/scope";
import { blockRenderers } from "./component-registry";
import { ContentRichText } from "./rich-text";

function optionalText(value: string | null | undefined): string | undefined {
  const text = value?.trim();
  if (!text) {
    return undefined;
  }
  return text;
}
function isBlockType(type: string): type is keyof typeof blockRenderers {
  return Object.hasOwn(blockRenderers, type);
}

export async function Page({ url, locale }: { url: string; locale: Locale }) {
  const slug = url.replaceAll(/^\/+|\/+$/gu, "") || "home";
  const page = await getPage(slug, locale);
  if (!page) {
    notFound();
  }
  const scope = await getContentScope();
  const seoTitle = optionalText(page.seo?.title);
  const seoDescription = optionalText(page.seo?.description);
  const metadata = (
    <>
      <title>{seoTitle ?? page.title}</title>
      <meta name="description" content={seoDescription ?? page.summary ?? ""} />
    </>
  );
  if (page.kind === "article") {
    return (
      <>
        {metadata}
        <ArticlePage
          title={page.title}
          summary={page.summary ?? ""}
          publishedAt={formatArticleDate(page.publishedAt, locale)}
          image={imageProps(
            page.image,
            scope.pathPrefix,
            scope.unoptimizedLocalMedia
          )}
          body={
            page.body ? (
              <ContentRichText data={page.body} locale={locale} />
            ) : null
          }
        />
      </>
    );
  }
  return (
    <main>
      {metadata}
      {page.blocks?.map((block) => {
        if (!isBlockType(block.blockType)) {
          return null;
        }
        const Renderer = blockRenderers[block.blockType];
        return <Renderer key={block.id} block={block} locale={locale} />;
      })}
    </main>
  );
}
