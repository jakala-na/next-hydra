import { HeroSection } from "@repo/design-system/components/cms/blocks/hero-section";
import type { ComponentProps, ReactNode } from "react";

import type { ResultOf } from "../../graphql";
import type { Inspector } from "../../lib/utils/live-preview-helper";
import { callToAction } from "../call-to-action";
import { imageProps } from "../image-props";
import type { HeroBlock } from "./hero-fragment";

export type HeroData = ResultOf<typeof HeroBlock>;
export interface HeroViewProps {
  data: HeroData;
  children: ReactNode;
  livePreviewProps?: ComponentProps<typeof HeroSection>["livePreviewProps"];
}

export function HeroView({
  data,
  children,
  livePreviewProps,
  localize,
  inspect,
}: HeroViewProps & {
  inspect?: Inspector;
  localize: (href: string) => string;
}) {
  return (
    <HeroSection
      livePreviewProps={livePreviewProps}
      title={data.title ?? ""}
      tagline={data.tagline ?? undefined}
      description={children}
      image={imageProps(data.image)}
      ctaLinks={(data.actionsCollection?.items ?? []).flatMap((action) => {
        const link = callToAction(action);
        return action && link
          ? [
              {
                label: link.title,
                livePreviewProps: inspect?.(action.sys.id, "label"),
                url: link.href.startsWith("/")
                  ? localize(link.href)
                  : link.href,
              },
            ]
          : [];
      })}
    />
  );
}
