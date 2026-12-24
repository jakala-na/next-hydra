import schema from "../content_types/landing_page.json" with { type: "json" };
import type { SearchContentType } from "./types.ts";

export const landingPageSearchType = {
  instructions: [
    "Use the page's display title and URL in the mapping. Check that content.title is populated when the optional display title is empty.",
  ],
  label: schema.title,
  mappingFields: ["display_title", "url"],
  searchTextRoot: "landing_pages",
  uid: schema.uid,
} satisfies SearchContentType;
