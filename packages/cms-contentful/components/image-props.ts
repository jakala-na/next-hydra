import type { ImageData } from "../lib/content";

export function imageProps(image: ImageData) {
  return image?.url
    ? {
        altText: image.description ?? "",
        height: image.height ?? undefined,
        url: image.url,
        width: image.width ?? undefined,
      }
    : undefined;
}
