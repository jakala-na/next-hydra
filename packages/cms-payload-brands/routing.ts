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

export function resolveBrandRoute(
  routes: readonly BrandRoute[],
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
