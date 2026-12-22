import { ArchitectureBoundary } from "@repo/demo-architecture/boundary";
import { cn } from "@repo/design-system/lib/utils";
import type { Locale } from "@repo/i18n";
import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { notFound } from "next/navigation";

import { getLandingPage } from "../../lib/landing-page";
import { entryLivePreview } from "../../lib/utils/live-preview-helper";
import ComponentRenderer from "../component-renderer";
import { ArticlePage } from "./article";

export async function LandingPage(props: { url: string; locale: Locale }) {
  const { url, locale } = props;

  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  const { pageData, livePreviewHash, tags } = await getLandingPage(url, locale);

  if (!pageData) {
    return <ArticlePage url={url} locale={locale} />;
  }

  const livePreviewHelper = entryLivePreview(pageData, !!livePreviewHash);

  return (
    <ArchitectureBoundary
      name="Contentstack page"
      description="Loads a Contentstack page and its blocks. Published pages use the shared CMS cache profile."
      cacheTags={tags}
      getCaching={() => {
        if (livePreviewHash) {
          return "Bypassed · preview";
        }
        return tags ? "Cached · CMS profile" : "Uncached · per request";
      }}
      composition="cms"
    >
      {pageData.display_title ? (
        <h1 className={cn(pageData.hide_display_title && "hidden")}>
          {pageData.display_title}
        </h1>
      ) : null}
      <ComponentRenderer
        data={pageData.components}
        livePreviewHelper={livePreviewHelper?.getNestedHelper("components")}
        dataType="modularBlocks"
        locale={locale}
      />
    </ArchitectureBoundary>
  );
}
