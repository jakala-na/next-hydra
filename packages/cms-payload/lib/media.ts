import { z } from "zod";

import { keys } from "../keys";
import type { Media } from "../payload-types";
import type { ContentScope } from "./scope";

const populatedMedia = z.object({
  alt: z.string(),
  height: z.number().nullish(),
  url: z.string().min(1),
  width: z.number().nullish(),
});
type ImageMetadata = z.infer<typeof populatedMedia>;
type MediaScope = Pick<ContentScope, "pathPrefix" | "unoptimizedLocalMedia">;

function mediaSource(value: string, scope?: MediaScope) {
  const origin = new URL(keys().PAYLOAD_PUBLIC_URL);
  const url = new URL(value, origin);
  if (url.origin !== origin.origin) {
    return { url: url.href };
  }
  return {
    url: `${scope?.pathPrefix ?? ""}${url.pathname}${url.search}${url.hash}`,
    ...(scope?.unoptimizedLocalMedia ? { unoptimized: true } : {}),
  };
}

export function scopedMediaUrl(value: string, scope: MediaScope) {
  return mediaSource(value, scope).url;
}

export function imageProps(
  image: number | Media | ImageMetadata | null | undefined,
  scope?: MediaScope
) {
  const result = populatedMedia.safeParse(image);
  if (!result.success) {
    return undefined;
  }
  const media = result.data;
  return {
    ...mediaSource(media.url, scope),
    altText: media.alt,
    height: media.height ?? undefined,
    width: media.width ?? undefined,
  };
}

const cardMedia = populatedMedia.pick({ alt: true }).extend({
  variants: z.object({
    card: z.object({
      height: z.number().positive(),
      url: z.string().min(1),
      width: z.number().positive(),
    }),
  }),
});

export function articleCardImage(
  image: number | Media | null | undefined,
  scope?: MediaScope
) {
  const card = cardMedia.safeParse(image);
  return imageProps(
    card.success ? { ...card.data.variants.card, alt: card.data.alt } : image,
    scope
  );
}
