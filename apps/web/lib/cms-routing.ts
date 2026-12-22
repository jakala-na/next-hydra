const SURROUNDING_SLASHES = /^\/+|\/+$/gu;
const NEXT_DYNAMIC_ROUTE_PLACEHOLDER = /^%%drp:url:[0-9a-f]*%%$/u;

function toCmsPath(path: string): string {
  const normalizedPath = path.trim().replaceAll(SURROUNDING_SLASHES, "");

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
