import { ArchitectureBoundary } from "@repo/demo-architecture/boundary";
import { ArticleCard } from "@repo/design-system/components/cms/article-card";
import type { ArticleTeaser } from "@repo/design-system/components/cms/article-card";
import type { Locale } from "@repo/i18n";
import type { ReactElement } from "react";

import { contentHref } from "./autocomplete-routing";
import type { ContentSearchHit } from "./contract";
import { decodeContentSearchHit } from "./contract";
import type { SearchHit } from "./search-collection";

export interface SearchResourceCardProps {
  readonly hit: ContentSearchHit;
  readonly layout?: "grid" | "row";
  readonly locale: Locale;
}

export const toSearchResourceCardPresentation = (
  hit: ContentSearchHit,
  locale: Locale
): ArticleTeaser => ({
  href: contentHref(hit, locale),
  id: hit.contentCard.id,
  image: hit.contentCard.image,
  publishedAt: hit.contentCard.publishedAt,
  summary: hit.contentCard.summary,
  title: hit.contentCard.title,
});

export function SearchResourceCard({
  hit,
  layout = "grid",
  locale,
}: SearchResourceCardProps): ReactElement {
  return (
    <ArchitectureBoundary
      composition="cms"
      description="Presents the canonical Resource card carried by a provider-normalized search hit."
      name="SearchResourceCard"
    >
      <ArticleCard
        article={toSearchResourceCardPresentation(hit, locale)}
        layout={layout}
      />
    </ArchitectureBoundary>
  );
}

export const ContentResultCard = ({
  hit,
  locale,
}: {
  readonly hit: SearchHit;
  readonly locale: Locale;
}) => (
  <SearchResourceCard
    hit={decodeContentSearchHit(hit)}
    locale={locale}
    layout="row"
  />
);
