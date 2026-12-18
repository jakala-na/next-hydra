import schema from "../content_types/article.json" with { type: "json" };
import type { SearchContentType } from "./types.ts";

export const articleSearchType = {
  instructions: [
    "Use the article title, summary, body rich text and URL. Keep draft articles out of the public index.",
  ],
  label: schema.title,
  mappingFields: ["title", "summary", "url"],
  searchTextRoot: "articles",
  uid: schema.uid,
} satisfies SearchContentType;
