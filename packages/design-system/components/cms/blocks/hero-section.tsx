import { useTranslations } from "@repo/i18n";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";

import type { LivePreviewProps } from "../../../lib/types";
import { Button } from "../../ui/button";
import { CmsImage } from "../image";
import type { CmsImageData } from "../image";

type HeroSectionProps = {
  tagline?: string;
  title: string;
  description: ReactNode;
  image?: CmsImageData;
  ctaLinks: {
    label: string;
    livePreviewProps?: Record<string, string>;
    url: string;
  }[];
  livePreviewProps?: LivePreviewProps<
    ["tagline", "title", "description", "image", "cta"]
  >;
};

export function HeroSection({
  title,
  description,
  image,
  ctaLinks,
  tagline,
  livePreviewProps,
}: HeroSectionProps) {
  const t = useTranslations("web.hero");
  const hasDescription = Boolean(description);
  return (
    <section className="relative overflow-hidden" {...livePreviewProps?.root}>
      <div className="container px-4 py-24 md:px-6 lg:px-8 lg:py-32">
        <div className="grid items-center gap-12 lg:grid-cols-2">
          <div className="space-y-8">
            {tagline ? (
              <div className="inline-block">
                <span
                  className="rounded-full bg-primary/10 px-4 py-2 font-medium text-primary text-sm"
                  {...livePreviewProps?.tagline}
                >
                  {tagline}
                </span>
              </div>
            ) : null}

            <h1
              className="text-balance font-bold text-5xl tracking-tight lg:text-7xl"
              {...livePreviewProps?.title}
            >
              {title}
            </h1>

            {hasDescription ? (
              <div
                className="max-w-xl text-muted-foreground text-xl leading-relaxed"
                {...livePreviewProps?.description}
              >
                {description}
              </div>
            ) : null}

            {ctaLinks.length > 0 ? (
              <div
                className="flex flex-col gap-4 sm:flex-row"
                {...livePreviewProps?.cta}
              >
                {ctaLinks.map((cta, index) => {
                  if (index === 0) {
                    return (
                      <Button
                        asChild
                        size="lg"
                        className="text-base"
                        key={`${cta.label}:${cta.url}`}
                      >
                        <a href={cta.url} {...cta.livePreviewProps}>
                          {cta.label}
                          <ArrowRight className="ml-2 h-5 w-5" />
                        </a>
                      </Button>
                    );
                  }
                  return (
                    <Button
                      asChild
                      size="lg"
                      variant="outline"
                      className="bg-transparent text-base"
                      key={`${cta.label}:${cta.url}`}
                    >
                      <a href={cta.url} {...cta.livePreviewProps}>
                        {cta.label}
                      </a>
                    </Button>
                  );
                })}
              </div>
            ) : null}
            {/** These sample statistics are static until the CMS supplies them. */}
            <div className="grid grid-cols-3 gap-8 border-t pt-8">
              <div>
                <div className="font-bold text-3xl text-primary">50+</div>
                <div className="text-muted-foreground text-sm">
                  {t("countries")}
                </div>
              </div>
              <div>
                <div className="font-bold text-3xl text-primary">10K+</div>
                <div className="text-muted-foreground text-sm">
                  {t("installations")}
                </div>
              </div>
              <div>
                <div className="font-bold text-3xl text-primary">24/7</div>
                <div className="text-muted-foreground text-sm">
                  {t("support")}
                </div>
              </div>
            </div>
          </div>

          {image ? (
            <div
              className="overflow-hidden rounded-lg bg-muted"
              {...livePreviewProps?.image}
            >
              <CmsImage
                image={image}
                fallbackClassName="aspect-square"
                preload
                sizes="(min-width: 96rem) 44.5rem, (min-width: 80rem) 36.5rem, (min-width: 64rem) 28.5rem, (min-width: 48rem) 45rem, (min-width: 40rem) 38rem, calc(100vw - 2rem)"
              />
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
