import type { ContentIndexingOperation } from "@repo/search/content-indexing";
import { Effect } from "effect";

import { createContentSearchProjection } from "./search/runtime";

export const contentIndexingOperations = [
  "upsert",
  "delete",
  "browse",
] as const satisfies readonly ContentIndexingOperation[];
export const loadContentSearchProjection = <E, R>(
  indexName: string,
  _configProvider: Effect.Effect<unknown, E, R>
) => Effect.succeed(createContentSearchProjection(indexName));
export const createContentIndexingHandoff = (indexName: string) =>
  ({
    tasks: [
      {
        id: "cms.payload.environment",
        title: "Configure the published Content writer",
        detail: `Configure web and CLI with ALGOLIA_APPLICATION_ID, ALGOLIA_CONTENT_WRITE_API_KEY and ALGOLIA_CONTENT_INDEX_NAME="${indexName}" from search provision. Restart or redeploy web after changing its environment.`,
        where: "Web and CLI environments",
      },
      {
        id: "cms.payload.backfill",
        title: "Index published content and reconcile orphan records",
        detail:
          "Reindex rebuilds all entries without saving them or changing their versions. prune and clear also support --dry-run and repeatable --id selection.",
        commands: [
          "pnpm --filter cli cli cms search reindex",
          "pnpm --filter cli cli cms search prune --dry-run",
        ],
        where: "Workspace root",
      },
      {
        id: "cms.payload.retry",
        title: "Check indexing status",
        detail:
          "The dashboard shows pending and failed records. Schedule authenticated GET requests to /api/cms/revalidate to deliver pending changes from external Local API writes. Use Retry failed in Search indexing or cms search index for failed records.",
        commands: ["pnpm --filter cli cli cms search status"],
        where: "Scheduler and workspace root",
      },
    ],
    title: "Complete Content indexing in Payload",
  }) as const;
