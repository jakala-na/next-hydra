import type { autocompleteLinks } from "./autocomplete-routing";
import type { SearchHit } from "./contract";

export type { SearchHit } from "./contract";

export interface SearchCollection {
  readonly id: string;
  readonly indexName: string;
  readonly label: "products" | "resources";
  readonly paginationLabel: "productsPagination" | "resourcesPagination";
  readonly autocompleteLabel: "products" | "content";
  readonly showMoreLabel: "showProducts" | "showResources";
  readonly autocompleteOrder: number;
  readonly fallbackSymbol: string;
  readonly attributes: readonly string[];
  readonly aliases: readonly string[];
  readonly facets: readonly {
    readonly id: string;
    readonly control: "range" | "refinement-list";
  }[];
  readonly layout: "grid" | "row";
  readonly resultType: string;
  readonly autocomplete: (
    hit: SearchHit,
    links: ReturnType<typeof autocompleteLinks>
  ) => {
    readonly href: string;
    readonly title: string;
    readonly description: string;
    readonly image?: { readonly url: string; readonly altText?: string };
  };
}
