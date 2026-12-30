import "server-only";
import { routing } from "@repo/i18n/routing";
import type { Locale } from "@repo/i18n/types";
import type { SitemapPage } from "@repo/seo/sitemap";
import { Schema } from "effect";
import { headers } from "next/headers";

import { storesForTenant } from "../store";
import type { StoreKey } from "../store";
import { storefrontOrigin } from "../store/request";
import { tenantHeaders } from "../store/tenant";
import { readCategories, readProductPages } from "./catalog-reads";
import { categoriesPath, categoryPath, productPath } from "./paths";

const mounts = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      tenant: Schema.NonEmptyString,
      pathPrefix: Schema.String,
    })
  )
);

async function sitemapMounts() {
  if (!tenantHeaders) {
    return [{ tenant: undefined, pathPrefix: "" }];
  }
  const incoming = await headers();
  const all = incoming.get(tenantHeaders.mounts);
  if (all) {
    return Schema.decodeSync(mounts)(decodeURIComponent(all));
  }
  const tenant = incoming.get(tenantHeaders.tenant);
  if (!tenant) {
    throw new Error("Missing tenant for catalog sitemap");
  }
  return [
    {
      tenant: decodeURIComponent(tenant),
      pathPrefix: incoming.get(tenantHeaders.prefix) ?? "",
    },
  ];
}

async function catalogPages(
  read: (locale: Locale, key: StoreKey) => Promise<SitemapPage[]>
) {
  const [sites, origin] = await Promise.all([
    sitemapMounts(),
    storefrontOrigin(),
  ]);
  const pages = await Promise.all(
    sites.flatMap(({ tenant, pathPrefix }) => {
      const stores = storesForTenant(tenant);
      return routing.locales.map(async (locale) => {
        const store = stores.find((row) => row.locale === locale);
        if (!store) {
          return [];
        }
        const entries = await read(locale, store.storeKey);
        if (!tenant) {
          return entries;
        }
        return entries
          .filter(
            (entry) =>
              !sites.some(
                (mount) =>
                  mount.pathPrefix !== pathPrefix &&
                  mount.pathPrefix.startsWith(`${pathPrefix}/`) &&
                  `${pathPrefix}${entry.path}/`.startsWith(
                    `${mount.pathPrefix}/`
                  )
              )
          )
          .map((entry) => ({
            ...entry,
            origin,
            id: `${tenant}:${pathPrefix}:${entry.id}`,
            path: pathPrefix + entry.path,
          }));
      });
    })
  );
  return pages.flat();
}

export async function getProductSitemapPages(): Promise<SitemapPage[]> {
  return await catalogPages(async (locale, key) => {
    const products = await readProductPages(locale, key);
    return products.map(({ id, slug }) => ({
      id,
      locale,
      path: productPath(slug),
    }));
  });
}

export async function getCategorySitemapPages(): Promise<SitemapPage[]> {
  return await catalogPages(async (locale, key) => {
    const categories = await readCategories(locale, key);
    return [
      { id: categoriesPath, locale, path: categoriesPath },
      ...categories.map(({ id, slug }) => ({
        id,
        locale,
        path: categoryPath(slug),
      })),
    ];
  });
}
