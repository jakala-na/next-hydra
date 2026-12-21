import { PreviewHero } from "../live-preview";
import type { ComponentBaseProps } from "../types";
import { HeroBlock } from "./hero-fragment";
import { HeroView } from "./hero-view";
import type { HeroData } from "./hero-view";

export function Hero({
  data,
  locale,
  localize,
  livePreviewHelper,
  renderRichText,
}: ComponentBaseProps<HeroData>) {
  const body = renderRichText(data.body);
  if (livePreviewHelper) {
    const livePreviewProps = livePreviewHelper.getUIProps({
      cta: "actions",
      description: "body",
      image: "image",
      tagline: "tagline",
      title: "title",
    });
    return (
      <PreviewHero
        data={data}
        locale={locale}
        livePreviewProps={livePreviewProps}
      >
        {body}
      </PreviewHero>
    );
  }
  return (
    <HeroView data={data} localize={localize}>
      {body}
    </HeroView>
  );
}
Hero.fragment = HeroBlock;
