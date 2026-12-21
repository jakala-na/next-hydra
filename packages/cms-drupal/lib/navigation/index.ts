import type { NavigationItem } from "@repo/design-system/components/layout/navigation";
import type { Locale } from "@repo/i18n";
import { cacheLife, cacheTag } from "next/cache";
import { draftMode } from "next/headers";

import { graphqlClient } from "../../client";
import { graphql } from "../../graphql";
import type { ResultOf } from "../../graphql";
import { toDrupalLangcode } from "../locale";

const navigationMenu = graphql(`
  fragment NavigationMenu on Menu @_unmask {
    items {
      title
      description
      url
      children {
        title
        description
        url
      }
    }
  }
`);

const navigationQuery = graphql(
  `
    query DrupalNavigation($langcode: String) {
      header: menu(name: MAIN, langcode: $langcode) {
        ...NavigationMenu
      }
      footer: menu(name: FOOTER, langcode: $langcode) {
        ...NavigationMenu
      }
      info {
        name
        slogan
      }
    }
  `,
  [navigationMenu]
);

type Menu = ResultOf<typeof navigationQuery>["header"];

function menuItems(menu: Menu): NavigationItem[] {
  return (
    menu?.items.map((item) => ({
      children: item.children.flatMap((child) =>
        child.url
          ? [
              {
                description: child.description ?? undefined,
                href: child.url,
                title: child.title,
              },
            ]
          : []
      ),
      href: item.url ?? undefined,
      title: item.title,
    })) ?? []
  );
}

async function loadNavigation(locale: Locale, preview: boolean) {
  const response = await graphqlClient(preview).query(navigationQuery, {
    langcode: toDrupalLangcode(locale),
  });

  if (response.error) {
    throw new Error("Failed to load Drupal navigation", {
      cause: response.error,
    });
  }

  return {
    brandName: response.data?.info.name ?? undefined,
    footerDescription: response.data?.info.slogan ?? undefined,
    footerItems: menuItems(response.data?.footer ?? null),
    navigationItems: menuItems(response.data?.header ?? null),
  };
}

async function getCachedNavigation(locale: Locale) {
  "use cache";
  cacheLife("days");
  cacheTag("menu");

  return await loadNavigation(locale, false);
}

export async function getNavigation(locale: Locale) {
  const { isEnabled: preview } = await draftMode();
  return preview
    ? await loadNavigation(locale, true)
    : await getCachedNavigation(locale);
}
