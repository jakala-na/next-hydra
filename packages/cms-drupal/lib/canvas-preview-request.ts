import { parsePreviewRequest } from "@drupal-canvas/headless";
import type { PreviewContext } from "@drupal-canvas/headless";
import { headers } from "next/headers";

/** Set by the CMS proxy from the request URL; never accepted from clients. */
export const CANVAS_PREVIEW_REQUEST_URL_HEADER = "x-canvas-preview-request-url";

/**
 * Preview settings Canvas signed into the current request URL, such as the
 * page template or pattern an editor previews on its own.
 */
export async function getRequestPreviewContext(): Promise<PreviewContext> {
  const requestHeaders = await headers();
  const requestUrl = requestHeaders.get(CANVAS_PREVIEW_REQUEST_URL_HEADER);
  if (!requestUrl) {
    return {};
  }
  const { pathname, search } = new URL(requestUrl);
  return parsePreviewRequest(`${pathname}${search}`);
}

/** Whether Canvas previews a page template or a pattern without a routed page. */
export async function isDetachedPreview(): Promise<boolean> {
  const { pageVariant, pattern } = await getRequestPreviewContext();
  return Boolean(pageVariant || pattern);
}
