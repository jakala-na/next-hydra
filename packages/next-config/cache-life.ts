import type { cmsCacheKeys } from "./keys";

const minute = 60;
const day = 24 * 60 * minute;

// Webhooks can expire tags in either mode. Select the longer fallback only
// after verifying delivery to this deployment with a real publication.
export function publishedCacheLife(
  mode: ReturnType<typeof cmsCacheKeys>["CMS_CACHE_MODE"]
) {
  return mode === "webhook"
    ? { expire: 7 * day, revalidate: day, stale: 5 * minute }
    : { expire: day, revalidate: 15 * minute, stale: 5 * minute };
}
