import { locales } from "@repo/i18n/config";
import type { CollectionConfig, Where } from "payload";

import { contentSearchIndexName } from "../lib/content-search";

// A page ID must survive deletion until the search provider confirms removal.
export const searchEntries = {
  slug: "search-entries" as const,
  admin: { hidden: true },
  access: {
    create: () => false,
    read: () => false,
    update: () => false,
    delete: () => false,
  },
  endpoints: false,
  graphQL: false,
  authorship: false,
  lockDocuments: false,
  timestamps: false,
  versions: false,
  indexes: [
    { fields: ["destination", "documentId", "locale"], unique: true },
    { fields: ["destination", "status", "changedAt"] },
  ],
  fields: [
    { name: "id", type: "text", required: true },
    { name: "destination", type: "text", required: true },
    { name: "documentId", type: "number", required: true },
    { name: "locale", type: "text", required: true },
    { name: "revision", type: "text", required: true },
    {
      name: "status",
      type: "select",
      required: true,
      options: ["pending", "indexed", "failed"],
    },
    { name: "changedAt", type: "date", required: true },
    { name: "indexedAt", type: "date" },
    { name: "fingerprint", type: "text" },
    { name: "lastError", type: "text" },
    { name: "claim", type: "text" },
    { name: "expiresAt", type: "date" },
  ],
} satisfies CollectionConfig;

export const entries = {
  collection: searchEntries.slug,
  overrideAccess: true,
  depth: 0,
} as const;
export const destination = () =>
  `${process.env.ALGOLIA_APPLICATION_ID ?? ""}:${contentSearchIndexName()}`;

export const selection = (ids?: readonly number[]): Where => ({
  destination: { equals: destination() },
  locale: { in: [...locales] },
  ...(ids && ids.length > 0 ? { documentId: { in: [...ids] } } : {}),
});
