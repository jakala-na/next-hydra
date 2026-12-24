import type { ContentIndexMaintenance } from "@repo/search/content-indexer";
import { algoliasearch } from "algoliasearch";
import type { Algoliasearch } from "algoliasearch";
import { z } from "zod";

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
  return {
    listObjectIDs: async () => {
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
    },
    delete: async (objectIDs) => {
      if (objectIDs.length) {
        await wait(
          await writer.deleteObjects({ indexName, objectIDs: [...objectIDs] })
        );
      }
    },
    upsert: async (documents) => {
      if (documents.length) {
        await wait(
          await writer.saveObjects({
            indexName,
            objects: documents.map((document) => ({ ...document })),
          })
        );
      }
    },
  };
}
