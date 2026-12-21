import { timingSafeEqual } from "node:crypto";

import { isRevalidatableTag } from "@repo/next-config/cache-tag";

const MAXIMUM_CACHE_TAGS = 32;

export function cacheTagsFromParameter(value: string | null): string[] {
  if (!value) {
    return [];
  }

  const tags = [...new Set(value.split(",").map((tag) => tag.trim()))];
  if (tags.length > MAXIMUM_CACHE_TAGS) {
    return [];
  }

  return tags.every(isRevalidatableTag) ? tags : [];
}

export function revalidationSecretsMatch(
  provided: string | null,
  configured: string | undefined
): boolean {
  if (!(provided && configured)) {
    return false;
  }

  const providedBytes = Buffer.from(provided);
  const configuredBytes = Buffer.from(configured);

  return (
    providedBytes.length === configuredBytes.length &&
    timingSafeEqual(providedBytes, configuredBytes)
  );
}
