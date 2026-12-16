import type { Locale } from "@repo/i18n";
import { createElement } from "react";
import type { ComponentProps, ReactNode } from "react";

import { ArticlePage } from "./pages/article";
import { LandingPage } from "./pages/landing-page";

type DataMap = {
  NodeArticle: ComponentProps<typeof ArticlePage>["data"];
  NodeLandingPage: ComponentProps<typeof LandingPage>["data"];
};
type PageKey = keyof DataMap;
type Page<K extends PageKey = PageKey> = {
  [P in K]: DataMap[P] & { __typename: P };
}[K];
type BaseData = {
  __typename: string;
};

export type DataWithTypename = Page | BaseData | null | undefined;

type PageMap = {
  [K in PageKey]: {
    Component: (props: { data: DataMap[K]; locale: Locale }) => ReactNode;
    getCacheTags: (data: DataMap[K]) => string[];
  };
};

const pageMap: PageMap = {
  NodeArticle: {
    Component: ArticlePage,
    getCacheTags: ArticlePage.getCacheTags,
  },
  NodeLandingPage: {
    Component: LandingPage,
    getCacheTags: LandingPage.getCacheTags,
  },
};

/** The page query selects each supported type's own fragment, so its typename determines its data. */
export function isSupportedPage(data: BaseData): data is Page {
  return Object.hasOwn(pageMap, data.__typename);
}

function renderPage<K extends PageKey>(data: Page<K>, locale: Locale) {
  return createElement(pageMap[data.__typename].Component, {
    data,
    locale,
  });
}

function pageCacheTags<K extends PageKey>(data: Page<K>) {
  return pageMap[data.__typename].getCacheTags(data);
}

type PageRendererProps = {
  data: DataWithTypename;
  locale: Locale;
};

export default function PageRenderer({ data, locale }: PageRendererProps) {
  return data && isSupportedPage(data) ? renderPage(data, locale) : null;
}

PageRenderer.getCacheTags = (data: DataWithTypename): string[] =>
  data && isSupportedPage(data) ? pageCacheTags(data) : [];
