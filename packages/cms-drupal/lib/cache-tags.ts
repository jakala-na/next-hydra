import { isRevalidatableTag } from "@repo/next-config/cache-tag";

const DRUPAL_NODE_ID_PATTERN = /^\d+$/u;

export function getNodeCacheTag(node: { id: string }): string {
  if (!DRUPAL_NODE_ID_PATTERN.test(node.id)) {
    throw new Error(`Expected a numeric Drupal node ID, received ${node.id}`);
  }

  return `node:${node.id}`;
}

export function getImageCacheTags(image: {
  __typename: string;
  id?: string;
}): string[] {
  return image.__typename === "MediaImage" && image.id
    ? [`media:${image.id}`]
    : [];
}

const NEXT_CACHE_TAG_MAX_ITEMS = 128;
const LIST_INVALIDATED_ENTITY = /^(?<entity>node|canvas_page|media):\d+$/u;

// The Drupal recipes send both entity and list tags on save. Only widen
// invalidation for those types, and only if the exact tags do not fit.
// Keep template, variant, file and custom module dependencies intact.
export function fitCacheTags(input: string[]): string[] | undefined {
  const tags = [...new Set(input)];
  if (tags.length === 0 || !tags.every(isRevalidatableTag)) {
    return undefined;
  }
  if (tags.length <= NEXT_CACHE_TAG_MAX_ITEMS) {
    return tags;
  }
  const counts = new Map<string, number>();
  for (const tag of tags) {
    const entity = LIST_INVALIDATED_ENTITY.exec(tag)?.groups?.entity;
    if (entity) {
      counts.set(entity, (counts.get(entity) ?? 0) + 1);
    }
  }
  let reduced = tags;
  // Widen the largest group first and retain exact tags for the other types.
  // oxlint-disable-next-line unicorn/no-array-sort -- Sort a new array on ES2022.
  const largestFirst = [...counts].sort((a, b) => b[1] - a[1]);
  for (const [type] of largestFirst) {
    reduced = [
      ...new Set(
        reduced.map((tag) =>
          LIST_INVALIDATED_ENTITY.exec(tag)?.groups?.entity === type
            ? `${type}_list`
            : tag
        )
      ),
    ];
    if (reduced.length <= NEXT_CACHE_TAG_MAX_ITEMS) {
      return reduced;
    }
  }
  return undefined;
}
