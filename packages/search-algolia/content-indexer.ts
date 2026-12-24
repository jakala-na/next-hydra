import type { ContentIndexMaintenance } from "@repo/search/content-indexer";
import type { ContentSearchHit } from "@repo/search/contract";
import type { Algoliasearch } from "algoliasearch";
import { algoliasearch } from "algoliasearch";
import { z } from "zod";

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

type WriterClient = Pick<
  Algoliasearch,
  "saveObjects" | "deleteObjects" | "waitForTask"
> & {
  readonly browse: (
    ...args: Parameters<Algoliasearch["browse"]>
  ) => ReturnType<Algoliasearch["browse"]>;
};

/** Wait for application before the CMS acknowledges its durable event. */
export function createContentIndexer(
  indexName: string,
  client?: WriterClient
): ContentIndexMaintenance {
  const writer =
    client ??
    algoliasearch(
      z.string().min(1).parse(process.env.ALGOLIA_APPLICATION_ID),
      z.string().min(1).parse(process.env.ALGOLIA_CONTENT_WRITE_API_KEY)
    );
  const wait = async (responses: readonly { taskID: number }[]) => {
    await Promise.all(
      responses.map(
        async (response) =>
          await writer.waitForTask({ indexName, taskID: response.taskID })
      )
    );
  };
  const safely = async <A>(operation: () => Promise<A>): Promise<A> => {
    try {
      return await operation();
    } catch {
      // Browse and task failures can also expose credentials and record bodies.
      throw new Error(
        `Algolia indexing failed for ${indexName}. Check the scoped Content write key and retry.`
      );
    }
  };
  return {
    listObjectIDs: async () =>
      await safely(async () => {
        // Finish the inventory before deleting: mutating an index while following
        // browse cursors can skip records. Retain identities, not document bodies.
        const ids: string[] = [];
        let cursor: string | undefined;
        do {
          const firstPage = { attributesToRetrieve: ["objectID"] };
          const browseParams = cursor ? { ...firstPage, cursor } : firstPage;
          // oxlint-disable-next-line no-await-in-loop -- Each browse cursor depends on the previous response.
          const response = await writer.browse({
            browseParams,
            indexName,
          });
          ids.push(...response.hits.map((hit) => hit.objectID));
          ({ cursor } = response);
        } while (cursor);
        return ids;
      }),
    delete: async (objectIDs) => {
      await safely(async () => {
        if (objectIDs.length) {
          await wait(
            await writer.deleteObjects({ indexName, objectIDs: [...objectIDs] })
          );
        }
      });
    },
    upsert: async (documents) => {
      await safely(async () => {
        if (documents.length) {
          await wait(
            await writer.saveObjects({
              indexName,
              objects: documents.map((document) => ({ ...document })),
            })
          );
        }
      });
    },
  };
}
