import type { Algoliasearch } from "algoliasearch";
import { describe, expect, it, vi } from "vitest";

import { createContentIndexer } from "./content-indexer";

describe("Content index writer", () => {
  it("waits for confirmed Algolia writes and deletes before resolving", async () => {
    const client = {
      browse: vi.fn<Algoliasearch["browse"]>(),
      deleteObjects: vi
        .fn<Algoliasearch["deleteObjects"]>()
        .mockResolvedValue([{ objectIDs: ["page:1"], taskID: 12 }]),
      saveObjects: vi
        .fn<Algoliasearch["saveObjects"]>()
        .mockResolvedValue([{ objectIDs: ["page:1"], taskID: 11 }]),
      waitForTask: vi
        .fn<Algoliasearch["waitForTask"]>()
        .mockResolvedValue({ status: "published" }),
    };
    const writer = createContentIndexer("test--content", client);
    await writer.upsert([
      {
        contentCard: { id: "1", path: "/guide", summary: "", title: "Guide" },
        locales: ["en-US"],
        objectID: "page:1",
      },
    ]);
    await writer.delete(["page:1"]);
    expect(client.waitForTask.mock.calls).toEqual([
      [{ indexName: "test--content", taskID: 11 }],
      [{ indexName: "test--content", taskID: 12 }],
    ]);
  });

  it("rejects when an accepted write's Algolia task fails", async () => {
    const client = {
      browse: vi.fn<Algoliasearch["browse"]>(),
      deleteObjects: vi.fn<Algoliasearch["deleteObjects"]>(),
      saveObjects: vi
        .fn<Algoliasearch["saveObjects"]>()
        .mockResolvedValue([{ objectIDs: ["page:1"], taskID: 11 }]),
      waitForTask: vi
        .fn<Algoliasearch["waitForTask"]>()
        .mockRejectedValue(new Error("secret-key: task confirmation failed")),
    };
    const writer = createContentIndexer("test--content", client);
    await expect(
      writer.upsert([
        {
          contentCard: { id: "1", path: "/guide", summary: "", title: "Guide" },
          locales: ["en-US"],
          objectID: "page:1",
        },
      ])
    ).rejects.toThrow("Algolia indexing failed for test--content");
  });

  it("inventories every cursor page without retrieving document bodies", async () => {
    const browse = vi
      .fn<Algoliasearch["browse"]>()
      .mockResolvedValueOnce({
        cursor: "next",
        hits: [{ objectID: "payload:pages:1:en-US" }],
      })
      .mockResolvedValueOnce({ hits: [{ objectID: "payload:pages:2:en-US" }] });
    const writer = createContentIndexer("test--content", {
      browse,
      deleteObjects: vi.fn<Algoliasearch["deleteObjects"]>(),
      saveObjects: vi.fn<Algoliasearch["saveObjects"]>(),
      waitForTask: vi.fn<Algoliasearch["waitForTask"]>(),
    });
    await expect(writer.listObjectIDs()).resolves.toEqual([
      "payload:pages:1:en-US",
      "payload:pages:2:en-US",
    ]);
    expect(browse.mock.calls).toEqual([
      [
        {
          browseParams: { attributesToRetrieve: ["objectID"] },
          indexName: "test--content",
        },
      ],
      [
        {
          browseParams: { attributesToRetrieve: ["objectID"], cursor: "next" },
          indexName: "test--content",
        },
      ],
    ]);
  });
});
