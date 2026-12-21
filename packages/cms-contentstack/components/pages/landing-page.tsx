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

  const { pageData, livePreviewHash } = await getLandingPage(url, locale);

  if (!pageData) {
    return <ArticlePage url={url} locale={locale} />;
  }

  const livePreviewHelper = entryLivePreview(pageData, !!livePreviewHash);

  return (
    <ArchitectureBoundary
      name="Contentstack page"
      description="Loads a Contentstack page and renders its blocks. Default profile: client cache 5m; the next request after 15m triggers background revalidation; no time-based expiry."
      cacheTags={["landing_page"]}
      caching={
        livePreviewHash ? "Bypassed · preview" : "Cached · revalidate after 15m"
      }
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
