const SURROUNDING_SLASHES = /^\/+|\/+$/gu;
const NEXT_DYNAMIC_ROUTE_PLACEHOLDER = /^%%drp:url:[0-9a-f]*%%$/u;

function toCmsPath(path: string): string {
  const normalizedPath = path.trim().replace(SURROUNDING_SLASHES, "");

  return normalizedPath ? `/${normalizedPath}` : "/";
}

export function resolveCmsPagePath(
  url: string | readonly string[] | undefined,
  homepageSlug: string
): string {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- The route parameter is declared as text or a list of segments.
  const requestedPath = typeof url === "string" ? url : url?.join("/");

  return requestedPath && !NEXT_DYNAMIC_ROUTE_PLACEHOLDER.test(requestedPath)
    ? toCmsPath(requestedPath)
    : toCmsPath(homepageSlug);
}

/** The web catch-all must look up the exact path stored in the CMS. */
export function publicCmsPagePath(path: string, homepageSlug: string) {
  const href = path === toCmsPath(homepageSlug) ? "/" : path;
  if (
    !href.startsWith("/") ||
    href.startsWith("/api/") ||
    /[?#%\\]/u.test(href)
  ) {
    return;
  }
  const segments = href === "/" ? undefined : href.slice(1).split("/");
  if (segments?.some((part) => !part || part === "." || part === "..")) {
    return;
  }
  return resolveCmsPagePath(segments, homepageSlug) === path ? href : undefined;
}
