import type { ContentIndexingOperation } from "@repo/search/content-indexing";
import { Effect } from "effect";

import { createContentSearchProjection } from "./search/runtime";

export const contentIndexingOperations = [
  "upsert",
  "delete",
] as const satisfies readonly ContentIndexingOperation[];

export const loadContentSearchProjection = (indexName: string) =>
  Effect.succeed(createContentSearchProjection(indexName));

export const createContentIndexingHandoff = (indexName: string) =>
  ({
    tasks: [
      {
        commands: [
          'pnpm --filter cli cli --env-file "$HOME/.config/contentful/my-site/hooks.env" cms webhooks --config "$HOME/.config/contentful/my-site/gateways.json"',
          'pnpm --filter cli cli --env-file "$HOME/.config/contentful/my-site/hooks.env" cms webhooks --config "$HOME/.config/contentful/my-site/gateways.json" --apply',
        ],
        detail: `Configure web with the signing secret, Delivery credentials and scoped writer for ${indexName}. Add "search-index" to the gateway's webhooks alongside "invalidate" in gateways.json. See packages/cms-contentful/README.md for the shared plan.`,
        id: "cms.contentful.webhooks",
        title: "Deploy web and register the Contentful search webhook",
        where: "Workspace root",
      },
      {
        commands: [
          "pnpm --filter cli cli search reindex --dry-run",
          "pnpm --filter cli cli search reindex",
        ],
        detail:
          "Use the same Delivery credentials and scoped Content writer in the CLI. Reindex all workspace locales or repeat --locale to select a subset.",
        id: "cms.contentful.backfill",
        title: "Index published articles and landing pages",
        where: "Workspace root",
      },
    ],
    title: "Connect Contentful to search",
  }) as const;
