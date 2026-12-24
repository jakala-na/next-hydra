import { z } from "zod";

import { keys } from "../keys";
import type { Media } from "../payload-types";

const populatedMedia = z.object({
  alt: z.string(),
  height: z.number().nullish(),
  url: z.string(),
  width: z.number().nullish(),
});
type ImageMetadata = z.infer<typeof populatedMedia>;
export function scopedMediaUrl(value: string, pathPrefix: string) {
  const origin = new URL(keys().PAYLOAD_PUBLIC_URL);
  const url = new URL(value, origin);
  return url.origin === origin.origin
    ? `${pathPrefix}${url.pathname}`
    : url.toString();
}
export function imageProps(
  image: number | Media | ImageMetadata | null | undefined,
  pathPrefix = "",
  unoptimizedLocalMedia = false
) {
  const result = populatedMedia.safeParse(image);
  if (!result.success) {
    return undefined;
  }
  const media = result.data;
  const origin = new URL(keys().PAYLOAD_PUBLIC_URL);
  const url = new URL(media.url, origin);
  return {
    altText: media.alt,
    height: media.height ?? undefined,
    unoptimized: unoptimizedLocalMedia && url.origin === origin.origin,
    url: scopedMediaUrl(media.url, pathPrefix),
    width: media.width ?? undefined,
  };
}
