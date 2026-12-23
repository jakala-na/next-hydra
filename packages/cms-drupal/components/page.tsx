import { isPageRedirect, getDraftData } from "@drupal-canvas/headless-next";
import { CanvasComponentTreeSchema } from "@drupal-canvas/headless/json-render";
import { ArchitectureBoundary } from "@repo/demo-architecture/boundary";
import type { Locale } from "@repo/i18n";
import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import type { Route } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { draftMode } from "next/headers";
import { notFound, permanentRedirect, redirect } from "next/navigation";

import { graphqlClient } from "../client";
import { graphql } from "../graphql";
import { fitCacheTags } from "../lib/cache-tags";
import {
  getCanvasCachePolicy,
  getCanvasPageCacheability,
  UNCACHED_CANVAS_LIFE,
} from "../lib/canvas-cacheability";
import { getCanvasPage } from "../lib/canvas-page";
import { getPageContent } from "../lib/canvas-page-template";
import { isDetachedPreview } from "../lib/canvas-preview-request";
import { toDrupalLangcode, toDrupalPath } from "../lib/locale";
import type {
  DrupalGraphqlPreviewContext,
  DrupalPreviewContext,
} from "../lib/preview-context";
import { getDrupalPreviewContext } from "../lib/preview-session";
import { CanvasComponentTree } from "./canvas-component-tree";
import PageRenderer, { isPageKey } from "./page-renderer";
import { articlePageFragment } from "./pages/article";
import { landingPageFragment } from "./pages/landing-page-query";

const routeQuery = graphql(
  `
    query DrupalRoute(
      $path: String!
      $revision: ID
      $langcode: String
      $preview: Boolean!
    ) {
      route(path: $path, revision: $revision, langcode: $langcode) {
        __typename
        ... on RouteInternal {
          entity {
            __typename
            ... on NodeInterface {
              id
            }
            ... on NodeArticle {
              canvasSlotAdditionalContent @include(if: $preview)
            }
            ...DrupalArticlePage
            ...DrupalLandingPage
          }
        }
      }
    }
  `,
  [articlePageFragment, landingPageFragment]
);

const pagePreviewQuery = graphql(
  `
    query DrupalPagePreview($id: ID!, $token: String!, $langcode: String) {
      preview(id: $id, token: $token, langcode: $langcode) {
        __typename
        ... on NodeInterface {
          id
        }
        ... on NodeArticle {
          canvasSlotAdditionalContent
        }
        ...DrupalArticlePage
        ...DrupalLandingPage
      }
    }
  `,
  [articlePageFragment, landingPageFragment]
);

const LEADING_SLASHES = /^\/+/u;
const MOVED_PERMANENTLY_STATUS = 301;
const PERMANENT_REDIRECT_STATUS = 308;

export function normalizeDrupalPath(path: string): string {
  if (path === "/") {
    return path;
  }
  return `/${path.replace(LEADING_SLASHES, "")}`;
}

async function getRouteEntity(
  path: string,
  locale: Locale,
  revision: string | null = null,
  preview = false
) {
  const response = await graphqlClient(preview).query(routeQuery, {
    langcode: toDrupalLangcode(locale),
    path: normalizeDrupalPath(path),
    preview,
    revision,
  });

  if (response.error) {
    throw new Error("Failed to load the Drupal route", {
      cause: response.error,
    });
  }

  const route = response.data?.route;
  return route?.__typename === "RouteInternal"
    ? (route.entity ?? undefined)
    : undefined;
}

async function getCachedRouteEntity(path: string, locale: Locale) {
  "use cache";

  const entity = await getRouteEntity(path, locale);
  if (!(entity && isPageKey(entity.__typename))) {
    cacheLife({ expire: 0, revalidate: 0, stale: 0 });
    return;
  }

  const tags = fitCacheTags(PageRenderer.getCacheTags(entity));
  if (tags) {
    cacheLife("cms");
    cacheTag(...tags);
  } else {
    cacheLife(UNCACHED_CANVAS_LIFE);
  }
  return entity;
}

async function getPagePreview(
  context: DrupalGraphqlPreviewContext,
  locale: Locale
) {
  const response = await graphqlClient(true).query(pagePreviewQuery, {
    id: context.id,
    langcode: toDrupalLangcode(locale),
    token: context.token,
  });

  if (response.error) {
    throw new Error("Failed to load the Drupal page preview", {
      cause: response.error,
    });
  }

  const preview = response.data?.preview;
  return preview && isPageKey(preview.__typename) ? preview : undefined;
}

async function getPageForContext(
  path: string,
  context: DrupalPreviewContext | undefined,
  locale: Locale
) {
  if (context?.path !== toDrupalPath(path, locale)) {
    return await getRouteEntity(path, locale);
  }

  return context.kind === "graphql"
    ? await getPagePreview(context, locale)
    : await getRouteEntity(path, locale, context.revision, true);
}

export async function Page(props: { url: string; locale: Locale }) {
  const { locale, url } = props;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  const { isEnabled: preview } = await draftMode();
  const previewContext = preview ? await getDrupalPreviewContext() : undefined;
  const normalizedPath = normalizeDrupalPath(url);
  const drupalPath = toDrupalPath(normalizedPath, locale);
  if (preview && (await isDetachedPreview())) {
    return null;
  }
  const canvasPage = await getCanvasPage(drupalPath);

  if (canvasPage && isPageRedirect(canvasPage)) {
    // SAFETY: Canvas supplies CMS-resolved redirect URLs outside Next.js's generated route catalogue.
    const destination = canvasPage.redirect.url as Route;
    if (
      canvasPage.redirect.statusCode === MOVED_PERMANENTLY_STATUS ||
      canvasPage.redirect.statusCode === PERMANENT_REDIRECT_STATUS
    ) {
      permanentRedirect(destination);
    }
    redirect(destination);
  }

  const draft = preview ? await getDraftData() : undefined;

  // Existing Drupal/GraphQL revision previews keep their authenticated data path.
  // Canvas draft sessions and published content use the enabled content template.
  const useDrupalPreview = previewContext?.path === drupalPath && !draft;
  if (canvasPage?.route.managedByCanvas && !useDrupalPreview) {
    return (
      <ArchitectureBoundary
        name="Canvas page"
        description="Shows Drupal’s cache limits and tags. The shared CMS profile caps these lifetimes. Preview bypasses caching."
        getCaching={() => {
          if (preview) {
            return "Bypassed · preview";
          }
          const metadata = getCanvasPageCacheability(canvasPage);
          if (!metadata) {
            return "Uncached · metadata unavailable";
          }
          if (metadata.maxAge === 0) {
            return "Uncached";
          }
          const policy = getCanvasCachePolicy(metadata);
          if (!policy) {
            return "Uncached · unsupported Drupal policy";
          }
          return "Cached · cacheLife";
        }}
        getCacheLife={() => {
          if (preview) {
            return undefined;
          }
          return (
            getCanvasCachePolicy(getCanvasPageCacheability(canvasPage))?.life ??
            UNCACHED_CANVAS_LIFE
          );
        }}
        getCacheTags={() => {
          if (preview) {
            return [];
          }
          return (
            getCanvasCachePolicy(getCanvasPageCacheability(canvasPage))?.tags ??
            []
          );
        }}
        composition="cms"
      >
        <CanvasComponentTree
          tree={getPageContent(canvasPage.content)}
          context={canvasPage.context}
          preview={canvasPage.isPreview}
        />
      </ArchitectureBoundary>
    );
  }

  const entity = preview
    ? await getPageForContext(normalizedPath, previewContext, locale)
    : await getCachedRouteEntity(normalizedPath, locale);

  if (!(entity && isPageKey(entity.__typename))) {
    notFound();
  }

  // A signed preview must use the slot from its authorized revision or form.
  const additionalContent =
    entity.__typename === "NodeArticle"
      ? CanvasComponentTreeSchema.nullish().parse(
          entity.canvasSlotAdditionalContent
        )
      : undefined;

  return (
    <ArchitectureBoundary
      name="Drupal page"
      description="Loads the Drupal content for this URL and selects its page template. Taggable published pages use the shared CMS cache profile."
      getCaching={() => {
        if (preview) {
          return "Bypassed · preview";
        }
        return fitCacheTags(PageRenderer.getCacheTags(entity))
          ? "Cached · CMS profile"
          : "Uncached · per request";
      }}
      getCacheTags={() =>
        preview ? [] : (fitCacheTags(PageRenderer.getCacheTags(entity)) ?? [])
      }
      composition="cms"
    >
      <PageRenderer
        data={entity}
        locale={locale}
        additionalContent={
          additionalContent ? (
            <CanvasComponentTree tree={additionalContent} />
          ) : undefined
        }
      />
    </ArchitectureBoundary>
  );
}
