import { isPageRedirect } from "@drupal-canvas/headless-next";
import { fetchPage as fetchPublishedCanvasPage } from "@drupal-canvas/headless/server";
import { cacheLife, cacheTag } from "next/cache";
import { draftMode } from "next/headers";
import { cache } from "react";

import { fetchDrupalRead } from "../fetch-drupal";
import { keys } from "../keys";
import {
  getCanvasCachePolicy,
  getCanvasPageCacheability,
  UNCACHED_CANVAS_LIFE,
} from "./canvas-cacheability";
import { canvasServer } from "./canvas-server";

export const SITE_SHELL_PATH = "/site-shell";

// The caller owns the cache entry. Apply even a short Drupal lifetime directly
// to that entry, without an intervening cache with a longer default lifetime.
export async function readPublishedCanvasPage(path: string) {
  const config = keys();
  const page = await fetchPublishedCanvasPage(path, {
    baseUrl: config.CANVAS_SITE_URL ?? config.DRUPAL_BASE_URL,
    fetchImpl: fetchDrupalRead,
  });

  if (!(page && !isPageRedirect(page))) {
    cacheLife(UNCACHED_CANVAS_LIFE);
    return page;
  }

  const policy = getCanvasCachePolicy(getCanvasPageCacheability(page));
  if (!policy) {
    cacheLife(UNCACHED_CANVAS_LIFE);
    return page;
  }

  // Next.js takes the shorter lifetime for each field, preserving Drupal's limits.
  cacheLife("cms");
  cacheLife(policy.life);
  cacheTag(...policy.tags);
  return page;
}

async function getCachedCanvasPage(path: string) {
  "use cache";
  return await readPublishedCanvasPage(path);
}

export const getCanvasPage = cache(async (path: string) => {
  const { isEnabled } = await draftMode();
  return isEnabled
    ? await canvasServer.fetchPage(path)
    : await getCachedCanvasPage(path);
});
