"use client";

import { HeroSection } from "@repo/design-system/components/cms/blocks/hero-section";

import { canvasMediaKeys } from "../../canvas-keys";
import type { CanvasComponentProps } from "../../generated/canvas-component-props";
import { hasSlotContent } from "../../lib/slot-content";

type CanvasHeroProps = CanvasComponentProps<"hero">;

function resolveDrupalMediaUrl(source: string): string {
  try {
    return new URL(source).toString();
  } catch {
    const siteUrl = canvasMediaKeys().CANVAS_SITE_URL;
    return siteUrl ? new URL(source, siteUrl).toString() : source;
  }
}

function ctaLink(label?: string, url?: string) {
  return label && url ? { label, url } : null;
}

export default function CanvasHero({
  content,
  description,
  image,
  primaryCtaLabel,
  primaryCtaUrl,
  secondaryCtaLabel,
  secondaryCtaUrl,
  tagline,
  title,
}: CanvasHeroProps) {
  const ctaLinks = [
    ctaLink(primaryCtaLabel, primaryCtaUrl),
    ctaLink(secondaryCtaLabel, secondaryCtaUrl),
  ].filter((link): link is { label: string; url: string } => link !== null);
  const slotHasContent = hasSlotContent(content);

  return (
    <HeroSection
      ctaLinks={ctaLinks}
      description={slotHasContent ? content : description}
      image={
        image
          ? {
              altText: image.alt ?? "",
              height: image.height,
              url: resolveDrupalMediaUrl(image.src),
              width: image.width,
            }
          : undefined
      }
      tagline={tagline}
      title={title}
    />
  );
}
