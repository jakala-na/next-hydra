import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

export const cmsProxy = (request: NextRequest): NextResponse | undefined => {
  // Identify if live_preview query param is present and redirect to /api/draft?originalUrl=<currentUrl>&[queryParams]
  const url = request.nextUrl;
  const { searchParams } = url;
  const originalPathname = url.pathname;
  const livePreview = searchParams.get("live_preview");
  const redirected = searchParams.get("redirected");

  if (livePreview && originalPathname !== "/api/draft" && !redirected) {
    const queryParams = searchParams.toString();
    const previewUrl = `/api/draft?originalPathname=${originalPathname}&${queryParams}`;
    return NextResponse.redirect(new URL(previewUrl, request.url));
  }

  // NEMO merges request overrides into the original request. Omitting a
  // header leaves the original value in place for the locale rewrite.
  const headers = new Headers(request.headers);
  if (livePreview || headers.has("x-live-preview")) {
    headers.set("x-live-preview", livePreview ?? "");
  }
  return NextResponse.next({ request: { headers } });
};

export const isCmsRoute = (_pathname: string) => false;
