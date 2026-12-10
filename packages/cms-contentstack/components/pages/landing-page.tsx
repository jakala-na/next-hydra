import { ArchitectureBoundary } from "@repo/demo-architecture/boundary";
import { cn } from "@repo/design-system/lib/utils";
import type { Locale } from "@repo/i18n";
import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { draftMode, headers } from "next/headers";
import { notFound } from "next/navigation";

import { graphqlClient } from "../../client";
import { entryLivePreview } from "../../lib/utils/live-preview-helper";
import { transformLocale } from "../../lib/utils/transform-locale";
import ComponentRenderer from "../component-renderer";
import { ArticlePage } from "./article";
import { landingPageQuery } from "./landing-page-query";

const getPageCached = async (
  url: string,
  locale: Locale,
  livePreviewHash: string | undefined
) => {
  "use cache";
  const response = await graphqlClient(livePreviewHash).query(
    landingPageQuery,
    {
      locale: transformLocale(locale),
      url,
    }
  );

  if (response.error) {
    throw new Error("Something went wrong");
  }

  const entry = response.data?.all_landing_page?.items?.[0];

  if (!entry) {
    return;
  }

  return entry;
};

export async function getLandingPage(url: string, locale: Locale) {
  // Check draft mode and headers outside of cached function
  const { isEnabled: isDraftModeEnabled } = await draftMode();

  let livePreviewHash = "";
  if (isDraftModeEnabled) {
    const requestHeaders = await headers();
    livePreviewHash = requestHeaders.get("x-live-preview") ?? "";
  }

  // Call cached function with livePreviewHash parameter
  return {
    entry: await getPageCached(url, locale, livePreviewHash),
    livePreviewHash,
  };
}

export async function LandingPage(props: { url: string; locale: Locale }) {
  const { url, locale } = props;

  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  const { entry: pageData, livePreviewHash } = await getLandingPage(
    url,
    locale
  );

  if (!pageData) {
    return <ArticlePage url={url} locale={locale} />;
  }

  const livePreviewHelper = entryLivePreview(pageData, !!livePreviewHash);

  return (
    <ArchitectureBoundary
      name="Contentstack page"
      description="Loads a Contentstack page and renders its blocks. Default profile: client cache 5m; the next request after 15m triggers background revalidation; no time-based expiry."
      caching="Cached · revalidate after 15m"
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
