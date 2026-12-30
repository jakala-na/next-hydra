import { relationshipId } from "@repo/cms-payload/lib/relationships";
import { z } from "zod";

export const brandId = z.number().int().positive();
export const hostName = z
  .string()
  .regex(
    /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u
  );
export const pathPrefix = z
  .string()
  .regex(/^(?:\/[a-z0-9]+(?:[-/][a-z0-9]+)*)?$/u)
  .refine(
    (value) => !/^\/(?:api|cms|_next|_brand-preview)(?:\/|$)/u.test(value),
    "Use a public brand path"
  );
export const routeRecord = z.object({
  brand: relationshipId,
  host: hostName,
  pathPrefix,
});
export type BrandRoute = z.infer<typeof routeRecord>;

export function resolveBrandRoute<Route extends BrandRoute>(
  routes: readonly Route[],
  host: string,
  pathname: string
) {
  const matches = routes.filter(
    (route) =>
      route.host === host &&
      (route.pathPrefix === "" ||
        pathname === route.pathPrefix ||
        pathname.startsWith(`${route.pathPrefix}/`))
  );
  // oxlint-disable-next-line unicorn/no-array-sort -- Only the freshly filtered array is mutated; the project targets ES2022.
  const [route] = matches.sort(
    (a, b) => b.pathPrefix.length - a.pathPrefix.length
  );
  if (!route) {
    return null;
  }
  return { ...route, pathname: pathname.slice(route.pathPrefix.length) || "/" };
}

export function requestHostname(host: string): string | null {
  try {
    const parsed = new URL(`http://${host}`);
    if (parsed.username || parsed.password || parsed.pathname !== "/") {
      return null;
    }
    const result = hostName.safeParse(parsed.hostname.toLowerCase());
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

// A more specific mount can shadow part of another brand's URL space.
export function publicMount(
  routes: readonly BrandRoute[],
  host: string,
  brand: number,
  pathname: string,
  prefix: string | null
) {
  return routes.find((route) => {
    if (
      route.brand !== brand ||
      route.host !== host ||
      (prefix !== null && prefix !== route.pathPrefix)
    ) {
      return false;
    }
    const path = route.pathPrefix + (pathname === "/" ? "" : pathname);
    const match = resolveBrandRoute(routes, host, path || "/");
    return match?.pathPrefix === route.pathPrefix;
  });
}

// A root mount is the dedicated brand site. Resolve ties deterministically
// so inserting routes in a different order cannot change canonical links.
export function canonicalMount(routes: readonly BrandRoute[], brand: number) {
  const candidates = routes.filter((route) => route.brand === brand);
  // oxlint-disable-next-line unicorn/no-array-sort -- Only the new array is mutated. The runtime target is ES2022.
  candidates.sort(
    (a, b) =>
      a.pathPrefix.length - b.pathPrefix.length ||
      a.host.localeCompare(b.host) ||
      a.pathPrefix.localeCompare(b.pathPrefix)
  );
  // A nested brand can own the path on the preferred host. Precompute
  // shadowed prefixes once per brand, then reuse them for every translation.
  const mounts = candidates.map((route) => ({
    route,
    excluded: routes
      .filter(
        (other) =>
          other.host === route.host &&
          other.pathPrefix.startsWith(`${route.pathPrefix}/`)
      )
      .map((other) => other.pathPrefix.slice(route.pathPrefix.length)),
  }));
  return (path: string) =>
    mounts.find(
      ({ excluded }) =>
        !excluded.some(
          (prefix) => path === prefix || path.startsWith(`${prefix}/`)
        )
    )?.route;
}

export function sitemapBrands(
  routes: readonly BrandRoute[],
  host: string,
  prefix: string
) {
  const brands = new Set(
    routes
      .filter(
        (route) =>
          route.host === host && (!prefix || prefix === route.pathPrefix)
      )
      .map((route) => route.brand)
  );
  return [...brands];
}
