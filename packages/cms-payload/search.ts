import type { ContentIndexingOperation } from "@repo/search/content-indexing";
import { createCanonicalContentSearchProjection } from "@repo/search/content-search-projection";
import type { ContentSearchProjectionFactory } from "@repo/search/content-search-projection";
import { Effect } from "effect";

export const contentIndexingOperations = [
  "upsert",
  "delete",
  "browse",
] as const satisfies readonly ContentIndexingOperation[];
export const createContentSearchProjection: ContentSearchProjectionFactory =
  createCanonicalContentSearchProjection;
export const loadContentSearchProjection = <E, R>(
  indexName: string,
  _configProvider: Effect.Effect<unknown, E, R>
) => Effect.succeed(createContentSearchProjection(indexName));
export const createContentIndexingHandoff = (indexName: string) =>
  ({
    instructions: [
      `Configure the Web runtime with ALGOLIA_APPLICATION_ID, ALGOLIA_CONTENT_WRITE_API_KEY and ALGOLIA_CONTENT_INDEX_NAME="${indexName}" from search provision.`,
      "Run `cms search reindex` with the Web environment to enqueue, process and reconcile published content, including orphaned Search records. It does not save CMS entries or change their versions.",
      "Native editorial, REST and GraphQL writes drain committed indexing events. Schedule the protected /api/cms/revalidate runner to retry failures and process SDK imports; cms search process finishes all pending events. Use cms search prune for orphan cleanup or cms search clear to remove Payload-owned records; both support --dry-run.",
    ],
    title: "Complete Content indexing in Payload",
  }) as const;
