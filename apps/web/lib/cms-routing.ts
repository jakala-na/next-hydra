// Next.js can supply a scalar fallback parameter while rendering a draft.
const NEXT_DYNAMIC_ROUTE_PLACEHOLDER = /^%%drp:url:[0-9a-f]*%%$/u;

export function resolveCmsPagePath(
  url: string | readonly string[] | undefined
) {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Next supplies a scalar or an array of route segments.
  const path = typeof url === "string" ? url : url?.join("/");
  if (!path || NEXT_DYNAMIC_ROUTE_PLACEHOLDER.test(path)) {
    return "/";
  }
  return `/${path.replaceAll(/^\/+|\/+$/gu, "")}`;
}
