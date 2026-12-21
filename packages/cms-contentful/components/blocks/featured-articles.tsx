import { getTranslations } from "@repo/i18n";

import type { ResultOf } from "../../graphql";
import { PreviewFeaturedArticles } from "../live-preview";
import type { ComponentBaseProps } from "../types";
import { FeaturedArticlesBlock } from "./featured-articles-fragment";
import { FeaturedArticlesView } from "./featured-articles-view";

export async function FeaturedArticles({
  data,
  locale,
  localize,
  livePreviewHelper,
  renderRichText,
}: ComponentBaseProps<ResultOf<typeof FeaturedArticlesBlock>>) {
  const t = await getTranslations({ locale, namespace: "web.article" });
  const props = {
    data,
    livePreviewProps: livePreviewHelper?.getUIProps({
      articles: "articles",
      description: "body",
      title: "title",
    }),
    locale,
    readMoreLabel: t("readGuide"),
  };
  const body = renderRichText(data.body);
  return livePreviewHelper ? (
    <PreviewFeaturedArticles {...props}>{body}</PreviewFeaturedArticles>
  ) : (
    <FeaturedArticlesView {...props} localize={localize}>
      {body}
    </FeaturedArticlesView>
  );
}

FeaturedArticles.fragment = FeaturedArticlesBlock;
