import type { NextRequest } from "next/server";

import { requestProxies } from "./extensions";

export async function cmsProxy(request: NextRequest) {
  for (const proxy of requestProxies) {
    // oxlint-disable-next-line no-await-in-loop -- Request transforms are ordered.
    const response = await proxy(request);
    if (response) {
      return response;
    }
  }
}
export const isCmsRoute = (pathname: string) =>
  pathname === "/cms" ||
  pathname.startsWith("/cms/") ||
  pathname === "/api/cms" ||
  pathname.startsWith("/api/cms/") ||
  pathname === "/api/draft" ||
  pathname === "/api/disable-draft";
