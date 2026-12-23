import { graphql } from "../../graphql";
import { CallToActionFields } from "../call-to-action-fragment";
import { PreviewHero } from "../live-preview";
import type { ComponentBaseProps } from "../types";
import { HeroView } from "./hero-view";
import type { HeroData } from "./hero-view";

export const HeroBlock = graphql(
  `
    fragment HeroBlock on Hero @_unmask {
      __typename
      sys {
        id
      }
      title
      tagline
      actionsCollection(limit: 2) {
        items {
          ...CallToActionFields
        }
      }
      body {
        json
      }
      image {
        __typename
        sys {
          id
        }
        url
        width
        height
        description
      }
    }
  `,
  [CallToActionFields]
);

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
