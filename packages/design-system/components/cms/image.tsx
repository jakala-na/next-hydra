import { cn } from "@repo/design-system/lib/utils";
import Image from "next/image";

export type CmsImageData = {
  altText: string;
  height?: number;
  url: string;
  width?: number;
  unoptimized?: boolean;
};

type CmsImageProps = {
  image: CmsImageData;
  sizes: string;
  preload?: boolean;
  className?: string;
  fallbackClassName: string;
  livePreviewProps?: Record<string, string>;
};

export function CmsImage({
  image,
  sizes,
  preload,
  className,
  fallbackClassName,
  livePreviewProps,
}: CmsImageProps) {
  const { width = 0, height = 0 } = image;
  const props = {
    ...livePreviewProps,
    alt: image.altText,
    preload,
    sizes,
    src: image.url,
    unoptimized: image.unoptimized,
  };
  if (width > 0 && height > 0) {
    return (
      <Image
        {...props}
        className={cn("h-auto w-full", className)}
        height={height}
        width={width}
      />
    );
  }
  return (
    <div className={cn("relative", fallbackClassName)}>
      <Image {...props} className={cn("object-contain", className)} fill />
    </div>
  );
}
