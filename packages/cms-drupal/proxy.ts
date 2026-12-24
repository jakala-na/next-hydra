import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/** Set by the CMS proxy from the request URL; never accepted from clients. */
export const CANVAS_PREVIEW_REQUEST_URL_HEADER = "x-canvas-preview-request-url";

// The web application's Nosecone proxy owns CSP, including editor origins.
// Drupal draft authentication and renewal are handled by its API routes.
// Canvas preview settings travel in the request URL; forward it to server
// components, which cannot read search params in layouts.
export const cmsProxy = (request: NextRequest) => {
  const headers = new Headers(request.headers);
  // Never accept the client's value: only the current URL supplies settings.
  headers.set(CANVAS_PREVIEW_REQUEST_URL_HEADER, request.url);
  return NextResponse.next({ request: { headers } });
};

export const isCmsRoute = (_pathname: string) => false;
