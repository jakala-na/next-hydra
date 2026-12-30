import { ArchitectureBoundary } from "@repo/demo-architecture/boundary";
import { ArticleCard } from "@repo/design-system/components/cms/article-card";
import type { ArticleTeaser } from "@repo/design-system/components/cms/article-card";
import { useTranslations } from "@repo/i18n";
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

// Providers can send either an ISO publication date or an editorial label.
function publicationLabel(value: string | undefined, locale: Locale) {
  if (!value || !/^\d{4}-\d{2}-\d{2}(?:T|$)/u.test(value)) {
    return value;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(date);
}

export const toSearchResourceCardPresentation = (
  hit: ContentSearchHit,
  locale: Locale
): ArticleTeaser => ({
  href: contentHref(hit, locale),
  id: hit.contentCard.id,
  image: hit.contentCard.image,
  publishedAt: publicationLabel(hit.contentCard.publishedAt, locale),
  summary: hit.contentCard.summary,
  title: hit.contentCard.title,
});

export function SearchResourceCard({
  hit,
  layout = "grid",
  locale,
}: SearchResourceCardProps): ReactElement {
  const t = useTranslations("web.search");
  return (
    <ArchitectureBoundary
      composition="cms"
      description="Presents the canonical Resource card carried by a provider-normalized search hit."
      name="SearchResourceCard"
    >
      <ArticleCard
        article={toSearchResourceCardPresentation(hit, locale)}
        layout={layout}
        readMoreLabel={t("readGuide")}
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
