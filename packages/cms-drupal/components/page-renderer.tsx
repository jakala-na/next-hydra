import type { Locale } from "@repo/i18n";
import type { ComponentProps, ReactNode } from "react";

import { ArticlePage, articlePageFragment } from "./pages/article";
import { LandingPage } from "./pages/landing-page";

export const pageMap = {
  NodeArticle: {
    Component: ArticlePage,
    fragment: articlePageFragment,
    getCacheTags: ArticlePage.getCacheTags,
  },
  NodeLandingPage: {
    Component: LandingPage,
    fragment: LandingPage.fragment,
    getCacheTags: LandingPage.getCacheTags,
  },
} as const;

type PageMap = typeof pageMap;
type PageKey = keyof PageMap;

// Keep the entity type paired with its own fragment, so the preview slot
// can only be passed to the article renderer.
export type DataWithTypename =
  | {
      [K in PageKey]: ComponentProps<PageMap[K]["Component"]>["data"] & {
        __typename: K;
      };
    }[PageKey]
  | null
  | undefined;

export function isPageKey(key: string): key is PageKey {
  return key in pageMap;
}

type PageRendererProps = {
  additionalContent?: ReactNode;
  data: DataWithTypename;
  locale: Locale;
};

export default function PageRenderer({
  additionalContent,
  data,
  locale,
}: PageRendererProps) {
  if (!(data && isPageKey(data.__typename))) {
    return null;
  }

  if (data.__typename === "NodeArticle") {
    return (
      <ArticlePage
        additionalContent={additionalContent}
        data={data}
        locale={locale}
      />
    );
  }
  return <LandingPage data={data} locale={locale} />;
}

PageRenderer.fragments = Object.values(pageMap).map(({ fragment }) => fragment);

PageRenderer.getCacheTags = (data: DataWithTypename): string[] => {
  if (!(data && isPageKey(data.__typename))) {
    return [];
  }

  return data.__typename === "NodeArticle"
    ? ArticlePage.getCacheTags(data)
    : LandingPage.getCacheTags(data);
};
