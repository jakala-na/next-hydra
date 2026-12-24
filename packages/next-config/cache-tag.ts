// A tag reused across renders must also be addressable by the CMS callback.
const CACHE_TAG_PATTERN = /^[\w:.-]{1,255}$/u;

export function isRevalidatableTag(tag: string): boolean {
  return CACHE_TAG_PATTERN.test(tag);
}
