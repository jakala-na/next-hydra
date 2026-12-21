"use client";

import { ContentfulLivePreview } from "@contentful/live-preview";
import {
  ContentfulLivePreviewProvider,
  useContentfulLiveUpdates,
} from "@contentful/live-preview/react";
import { withListKeys } from "@repo/design-system/lib/with-list-keys";
import type { Locale } from "@repo/i18n";
import { getPathname } from "@repo/i18n/navigation";
import { useRouter } from "next/navigation";
import { Fragment, useEffect } from "react";
import type { ReactNode } from "react";

import type {
  ArticlePage,
  Block,
  Body,
  InlineReference,
  LandingPage,
} from "../lib/content";
import { inspectorFor } from "../lib/utils/live-preview-helper";
import { FeaturedArticlesView } from "./blocks/featured-articles-view";
import type { FeaturedArticlesViewProps } from "./blocks/featured-articles-view";
import { HeroView } from "./blocks/hero-view";
import type { HeroViewProps } from "./blocks/hero-view";
import { ArticleView } from "./pages/article-view";
import type { ArticleViewProps } from "./pages/article-view";
import { indexReferences, richText } from "./rich-text";

export function PreviewProvider(props: {
  children: ReactNode;
  space: string;
  environment: string;
  locale: Locale;
}) {
  const router = useRouter();
  // Saved changes can introduce brand new references or server-fetched data.
  useEffect(
    () =>
      ContentfulLivePreview.subscribe("save", {
        callback: () => {
          router.refresh();
        },
      }),
    [router]
  );
  return (
    <ContentfulLivePreviewProvider
      {...props}
      enableInspectorMode
      enableLiveUpdates
      targetOrigin="https://app.contentful.com"
    />
  );
}

export function PreviewHero({
  locale,
  data,
  ...props
}: HeroViewProps & { locale: Locale }) {
  const updated = useContentfulLiveUpdates(data, { locale });
  return (
    <HeroView
      {...props}
      data={updated}
      inspect={inspectorFor(locale)}
      localize={(href) => getPathname({ href, locale })}
    />
  );
}

export function PreviewFeaturedArticles({
  data,
  locale,
  ...props
}: FeaturedArticlesViewProps) {
  const updated = useContentfulLiveUpdates(data, { locale });
  return (
    <FeaturedArticlesView
      {...props}
      data={updated}
      locale={locale}
      inspect={inspectorFor(locale)}
      localize={(href) => getPathname({ href, locale })}
    />
  );
}

export function PreviewArticle({
  locale,
  data,
  ...props
}: ArticleViewProps & { locale: Locale }) {
  const updated = useContentfulLiveUpdates(data, { locale });
  return <ArticleView {...props} data={updated} />;
}

export function PreviewBody({
  data,
  locale,
  references,
  embeds,
}: {
  data: Pick<Block | ArticlePage, "__typename" | "sys"> & { body: Body };
  locale: Locale;
  references: InlineReference[];
  embeds: Map<string, ReactNode>;
}): ReactNode {
  const updated = useContentfulLiveUpdates(data, { locale });
  const linked = useContentfulLiveUpdates(references, {
    locale,
    skip: references.length === 0,
  });
  return richText(
    updated.body,
    {
      inspect: inspectorFor(locale),
      links: indexReferences(linked),
      localize: (href) => getPathname({ href, locale }),
    },
    (id): ReactNode => embeds.get(id)
  );
}

// The editor can reorder existing entries without importing their adapters.
export function PreviewComponents({
  data,
  locale,
  components,
}: {
  data: Pick<LandingPage, "__typename" | "sys"> & {
    componentsCollection: { items: Pick<Block, "__typename" | "sys">[] };
  };
  locale: Locale;
  components: Map<string, ReactNode>;
}) {
  const updated = useContentfulLiveUpdates(data, { locale });
  const items =
    updated.componentsCollection?.items.filter((item) => item !== null) ?? [];
  return withListKeys(items, (item) => item.sys.id).map(({ item, key }) => (
    <Fragment key={key}>{components.get(item.sys.id)}</Fragment>
  ));
}
