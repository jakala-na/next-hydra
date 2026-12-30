import { keys } from "@repo/cms-payload/keys";
import { contentPath, pagePath, scopedLink } from "@repo/cms-payload/lib/paths";
import { relationshipId } from "@repo/cms-payload/lib/relationships";
import type { ContentScope } from "@repo/cms-payload/lib/scope";
import { defaultLocale, locales } from "@repo/i18n/config";
import { i18nProxy } from "@repo/i18n/proxy";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { brandHeader, canEditBrand } from "./access";
import {
  brandId,
  canonicalMount,
  sitemapBrands,
  publicMount,
  requestHostname,
  resolveBrandRoute,
} from "./routing";
import type { BrandRoute } from "./routing";
import { brandsCollection, readBrandRoutes } from "./store";
import { payloadTenant } from "./tenant-headers";

async function getCms() {
  // Extension bindings are also loaded by provisioning, before credentials exist.
  // Initialize the provider only when handling a CMS request.
  const client = await import("@repo/cms-payload/client");
  return await client.getCms();
}

function siteOrigin(host: string) {
  const origin = new URL(keys().PAYLOAD_PUBLIC_URL);
  origin.hostname = host;
  return origin.origin;
}

function canonicalSite(routes: BrandRoute[], brand: number) {
  const resolve = canonicalMount(routes, brand);
  return (path: string) => {
    const route = resolve(path);
    return (
      route && {
        publicOrigin: siteOrigin(route.host),
        pathPrefix: route.pathPrefix,
      }
    );
  };
}

function scopeFor(
  id: number,
  pathPrefix = "",
  publicOrigin?: string
): ContentScope {
  return {
    context: { brandScopeId: id },
    key: `brand:${id}`,
    pathPrefix,
    publicOrigin,
    // Local media needs the original routing host and editorial cookie.
    unoptimizedLocalMedia: true,
    where: { tenant: { equals: id } },
  };
}

async function brandScope(): Promise<ContentScope> {
  const incoming = await headers();
  const id = z.coerce
    .number()
    .pipe(brandId)
    .safeParse(incoming.get(brandHeader));
  const host = requestHostname(incoming.get("host") ?? "");
  if (!id.success || !host) {
    notFound();
  }
  return scopeFor(
    id.data,
    incoming.get(payloadTenant.prefix) ?? "",
    siteOrigin(host)
  );
}

async function discoveryRequest() {
  const incoming = await headers();
  const host = requestHostname(incoming.get("host") ?? "");
  const prefix = incoming.get(payloadTenant.prefix) ?? "";
  if (!host || prefix.startsWith("/_brand-preview/")) {
    notFound();
  }
  return { host, prefix };
}

export const brandScopes = {
  current: brandScope,
  async canonical(scope: ContentScope, path: string) {
    const routes = await readBrandRoutes(await getCms());
    return canonicalSite(
      routes,
      brandId.parse(scope.context.brandScopeId)
    )(path);
  },
  async sitemap() {
    const { host, prefix } = await discoveryRequest();
    const routes = await readBrandRoutes(await getCms());
    return sitemapBrands(routes, host, prefix).map((brand) => ({
      scope: scopeFor(brand),
      canonical: canonicalSite(routes, brand),
    }));
  },
  async sitemapUrl() {
    const { host, prefix } = await discoveryRequest();
    return new URL(`${prefix}/sitemap.xml`, siteOrigin(host)).href;
  },
};

function protectedRoute(path: string) {
  return (
    path === "/cms" ||
    path.startsWith("/cms/") ||
    path === "/api/cms" ||
    path.startsWith("/api/cms/") ||
    path === "/api/draft" ||
    path === "/api/disable-draft"
  );
}

export async function brandProxy(request: NextRequest) {
  // Every matching request loses externally supplied scope headers. The proxy
  // resolves routing metadata itself; the Payload editor cookie is not a public
  // brand selector. x-forwarded-host is deliberately not trusted.
  request.headers.delete(payloadTenant.tenant);
  request.headers.delete(payloadTenant.mounts);
  request.headers.delete(payloadTenant.origin);
  request.headers.delete(brandHeader);
  request.headers.delete(payloadTenant.prefix);
  const originalPath = request.nextUrl.pathname;
  if (
    originalPath === "/cms" ||
    originalPath.startsWith("/cms/") ||
    originalPath === "/api/draft" ||
    originalPath === "/api/disable-draft"
  ) {
    return;
  }
  const cms = await getCms();
  let id: number;
  let tenant: string;
  let prefix: string;
  let path: string;
  const segments = originalPath.split("/");
  const locale = locales.find((value) => value === segments[1]);
  const unlocalized = locale ? `/${segments.slice(2).join("/")}` : originalPath;
  const preview = /^\/_brand-preview\/(?<id>\d+)(?<path>\/.*)?$/u.exec(
    unlocalized
  );
  if (preview) {
    const parsed = brandId.safeParse(Number(preview.groups?.id));
    const { user } = await cms.auth({ headers: request.headers });
    if (!parsed.success || !canEditBrand(user, parsed.data)) {
      return NextResponse.json(
        { error: "Editorial brand access required" },
        {
          status: 401,
        }
      );
    }
    id = parsed.data;
    const brand = await cms.findByID({
      collection: brandsCollection,
      id,
      overrideAccess: true,
      depth: 0,
    });
    tenant = z.object({ slug: z.string() }).parse(brand).slug;
    prefix = `/_brand-preview/${id}`;
    const previewPath = preview.groups?.path ?? "/";
    path = locale
      ? `/${locale}${previewPath === "/" ? "" : previewPath}`
      : previewPath;
  } else {
    const host = requestHostname(request.headers.get("host") ?? "");
    if (!host) {
      return NextResponse.json({ error: "Unknown brand" }, { status: 404 });
    }
    const routes = await readBrandRoutes(cms, host);
    if (routes.length) {
      request.headers.set(payloadTenant.origin, siteOrigin(host));
    }
    // The host-wide sitemap includes every mounted brand. Host discovery
    // must not depend on the browser language or pick a tenant arbitrarily.
    if (
      routes.length &&
      (originalPath === "/robots.txt" || originalPath === "/sitemap.xml")
    ) {
      request.headers.set(
        payloadTenant.mounts,
        encodeURIComponent(
          JSON.stringify(
            routes.map(({ tenant: slug, pathPrefix }) => ({
              tenant: slug,
              pathPrefix,
            }))
          )
        )
      );
      request.nextUrl.pathname = `/${defaultLocale}${originalPath}`;
      return NextResponse.rewrite(request.nextUrl, {
        request: { headers: request.headers },
      });
    }
    // Accept locale-first navigation from the shared region selector as well.
    const route = resolveBrandRoute(routes, host, unlocalized);
    if (!route) {
      // The central editor API remains available to authenticated editors;
      // anonymous collection access fails closed without a resolved brand.
      return protectedRoute(originalPath)
        ? undefined
        : NextResponse.json({ error: "Unknown brand" }, { status: 404 });
    }
    ({ brand: id, tenant, pathPrefix: prefix } = route);
    path = locale
      ? `/${locale}${route.pathname === "/" ? "" : route.pathname}`
      : route.pathname;
  }
  request.headers.set(payloadTenant.tenant, encodeURIComponent(tenant));
  request.headers.set(brandHeader, String(id));
  request.headers.set(payloadTenant.prefix, prefix);
  request.nextUrl.pathname = path;
  if (path === "/sitemap.xml" || path === "/robots.txt") {
    request.nextUrl.pathname = `/${defaultLocale}${path}`;
    return NextResponse.rewrite(request.nextUrl, {
      request: { headers: request.headers },
    });
  }
  // OAuth protocol paths must reach the provider without locale rewriting.
  if (
    protectedRoute(path) ||
    /^\/account\/(?:login|authorize|refresh|logout(?:\/continue|\/complete)?)$/u.test(
      path
    )
  ) {
    return NextResponse.rewrite(request.nextUrl, {
      request: { headers: request.headers },
    });
  }
  const localized = i18nProxy(request);
  const redirect = localized.headers.get("location");
  if (redirect) {
    const destination = new URL(redirect);
    destination.pathname = scopedLink(destination.pathname, {
      pathPrefix: prefix,
    });
    localized.headers.set("location", destination.toString());
  } else if (prefix && locale && path === `/${locale}`) {
    // With an empty optional catch-all, Vercel can retain the original
    // directory as the page slug. Give the internal rewrite an explicit
    // homepage segment while keeping the public URL and locale cookie.
    request.nextUrl.pathname = `/${locale}/home`;
    localized.headers.delete("x-middleware-next");
    localized.headers.set("x-middleware-rewrite", request.nextUrl.toString());
  } else if (!localized.headers.has("x-middleware-rewrite")) {
    // Already-localized URLs still need a rewrite: the browser's URL retains
    // its brand prefix even when next-intl would normally pass it through.
    localized.headers.delete("x-middleware-next");
    localized.headers.set("x-middleware-rewrite", request.nextUrl.toString());
  }
  return localized;
}

const previewCookie = "cms-brand-preview";
const previewContext = z.tuple([
  z.coerce.number().int().positive().safe(),
  z.coerce.number().int().positive().safe(),
  z.enum(locales),
]);

async function enterPreview(
  page: { id: number; slug: string },
  locale: string
) {
  // The draft route already loaded the document with the editor's access.
  const { tenant } = z.object({ tenant: relationshipId }).parse(page);
  const path = scopedLink(contentPath(page.slug, locale), {
    pathPrefix: `/_brand-preview/${tenant}`,
  });
  const store = await cookies();
  store.set(previewCookie, `${tenant}:${page.id}:${locale}`, {
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secure: new URL(keys().PAYLOAD_PUBLIC_URL).protocol === "https:",
  });
  return path;
}

async function exitPreview(request: Request, enabled: boolean) {
  const store = await cookies();
  const value = store.get(previewCookie)?.value;
  store.delete(previewCookie);
  const editor = new URL("/cms", keys().PAYLOAD_PUBLIC_URL).href;
  const host = requestHostname(request.headers.get("host") ?? "");
  if (!enabled || !value || !host) {
    return editor;
  }
  const context = previewContext.safeParse(value.split(":"));
  if (!context.success) {
    return editor;
  }
  const [brand, id, locale] = context.data;
  const scope = request.headers.get(brandHeader);
  if (scope !== null && scope !== String(brand)) {
    return editor;
  }

  // The cookie is only a lookup hint. Resolve the current public slug with
  // anonymous access so draft-only pages and other brands cannot be exposed.
  const cms = await getCms();
  const {
    docs: [page],
  } = await cms.find({
    collection: "pages",
    context: { brandScopeId: brand },
    depth: 0,
    draft: false,
    fallbackLocale: false,
    limit: 1,
    locale,
    overrideAccess: false,
    select: { slug: true },
    user: null,
    where: { and: [{ id: { equals: id } }, { tenant: { equals: brand } }] },
  });
  if (!page) {
    return editor;
  }
  const prefix = request.headers.get(payloadTenant.prefix);
  const route = publicMount(
    await readBrandRoutes(cms, host),
    host,
    brand,
    pagePath(page.slug),
    prefix === `/_brand-preview/${brand}` ? null : prefix
  );
  if (!route) {
    return editor;
  }
  // Another tab may have changed the language since preview started.
  // The public default-locale URL has no prefix to override that preference.
  store.set("NEXT_LOCALE", locale, { path: "/", sameSite: "lax" });
  return scopedLink(contentPath(page.slug, locale), route);
}

export const brandPreviewPaths = { enter: enterPreview, exit: exitPreview };
