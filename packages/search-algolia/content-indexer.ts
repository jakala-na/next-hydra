import type { ContentSearchHit } from "@repo/search/contract";
import { algoliasearch } from "algoliasearch";

export type ContentWrite =
  | {
      action: "updateObject";
      body: ContentSearchHit & { locales: string[]; searchText: string };
    }
  | { action: "deleteObject"; body: { objectID: string } };

export function createContentWriter(
  applicationId: string,
  writeKey: string,
  indexName: string,
  waitForCompletion: boolean
) {
  const client = algoliasearch(applicationId, writeKey);
  return async (requests: ContentWrite[]) => {
    try {
      const { taskID } = await client.batch({
        batchWriteParams: { requests },
        indexName,
      });
      if (waitForCompletion) {
        await client.waitForTask({ indexName, taskID });
      }
      return taskID;
    } catch {
      // SDK errors can contain the request headers and the full record.
      throw new Error(
        `Algolia indexing failed for ${indexName}. Check the scoped Content write key and retry.`
      );
    }
  };
}
