import { CONTENT_HIT_ATTRIBUTES, decodeContentSearchHit } from "./contract";
import type { SearchCollection } from "./search-collection";

export const contentCollection: SearchCollection = {
  aliases: ["content"],
  attributes: CONTENT_HIT_ATTRIBUTES,
  autocomplete: (hit, links) => {
    const content = decodeContentSearchHit(hit);
    return {
      description: content.contentCard.summary,
      href: links.content(content),
      image: content.contentCard.image,
      title: content.contentCard.title,
    };
  },
  autocompleteLabel: "content",
  autocompleteOrder: 0,
  facets: [],
  fallbackSymbol: "§",
  id: "resources",
  indexName: "content",
  label: "resources",
  showMoreLabel: "showResources",
  layout: "row",
  paginationLabel: "resourcesPagination",
  resultType: "resource",
};
