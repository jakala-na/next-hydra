/* oxlint-disable no-await-in-loop -- The integration check verifies each committed state before its next mutation. */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { setImmediate as yieldTask } from "node:timers/promises";

import type { ContentIndexMaintenance } from "@repo/search/content-indexer";
import { decodeContentSearchHit } from "@repo/search/contract";
import type { ContentSearchDocument } from "@repo/search/contract";

import { getCms } from "../client";
import {
  contentObjectID,
  drainContentSearch,
  queueContentBackfill,
} from "../lib/content-search";
import {
  cleanupContentSearch,
  reindexContentSearch,
} from "../lib/search-maintenance";

// --local verifies the real PostgreSQL queue and published Local API with a
// deterministic delivery double. Omit it for real Algolia task/read verification.
const local = process.argv.includes("--local");
const records = new Map<string, ContentSearchDocument>();
const double: ContentIndexMaintenance = {
  listObjectIDs: async () => await Promise.resolve([...records.keys()]),
  delete: async (values) => {
    await yieldTask();
    for (const id of values) {
      records.delete(id);
    }
  },
  upsert: async (documents) => {
    await yieldTask();
    for (const doc of documents) {
      records.set(doc.objectID, doc);
    }
  },
};
const indexName =
  process.env.ALGOLIA_CONTENT_INDEX_NAME ??
  `${process.env.ALGOLIA_INDEX_PREFIX ? `${process.env.ALGOLIA_INDEX_PREFIX}--` : ""}content`;
const cms = await getCms();
const ids: number[] = [];
const suffix = randomBytes(5).toString("hex");
function verificationSignal() {
  // The Promise executor runs synchronously before the signal is returned.
  let notify!: () => void;
  // oxlint-disable-next-line promise/avoid-new -- This test controls a worker's external task completion to prove mutual exclusion.
  const promise = new Promise<void>((resolve) => {
    notify = resolve;
  });
  return { promise, resolve: notify };
}
async function drain() {
  let more = true;
  while (more) {
    const result = await drainContentSearch(local ? double : undefined);
    assert.ok(
      result.drained || !result.remaining,
      "Indexing worker acquired its PostgreSQL lock"
    );
    more = result.remaining;
  }
}
async function record(id: number, locale = "en-US") {
  const objectID = contentObjectID(id, locale);
  if (local) {
    return records.get(objectID);
  }
  const applicationID = process.env.ALGOLIA_APPLICATION_ID;
  const apiKey = process.env.ALGOLIA_SEARCH_API_KEY;
  assert.ok(
    applicationID && apiKey,
    "Load the provisioned Algolia runtime credentials"
  );
  const response = await fetch(
    `https://${applicationID}.algolia.net/1/indexes/${encodeURIComponent(indexName)}/${encodeURIComponent(objectID)}`,
    {
      headers: {
        "x-algolia-api-key": apiKey,
        "x-algolia-application-id": applicationID,
      },
    }
  );
  if (response.status === 404) {
    return undefined;
  }
  assert.ok(response.ok, `Algolia record read returned ${response.status}`);
  return decodeContentSearchHit(await response.json());
}
try {
  await drain();
  const page = await cms.create({
    collection: "pages",
    data: {
      _status: "published",
      kind: "article",
      slug: `articles/verification-${suffix}`,
      summary: "Published summary",
      title: `Published article ${suffix}`,
    },
    overrideAccess: true,
  });
  ids.push(page.id);
  await drain();
  assert.ok(
    JSON.stringify(await record(page.id)).includes(
      `Published article ${suffix}`
    )
  );
  assert.equal(
    await record(page.id, "fr-FR"),
    undefined,
    "Publishing one locale does not index unpublished locales"
  );
  await cms.update({
    collection: "pages",
    data: { _status: "published", title: `Published article ${suffix}` },
    id: page.id,
    locale: "fr-FR",
    overrideAccess: true,
  });
  await drain();
  assert.ok(
    JSON.stringify(await record(page.id, "fr-FR")).includes(
      `/articles/verification-${suffix}`
    )
  );

  await cms.update({
    collection: "pages",
    data: { title: `Private draft ${suffix}` },
    draft: true,
    id: page.id,
    overrideAccess: true,
  });
  await drain();
  assert.ok(
    !JSON.stringify(await record(page.id)).includes("Private draft"),
    "Draft content never reaches Search"
  );

  await cms.update({
    collection: "pages",
    data: {
      _status: "published",
      slug: `articles/renamed-${suffix}`,
      title: `Renamed article ${suffix}`,
    },
    id: page.id,
    overrideAccess: true,
  });
  await drain();
  assert.ok(
    JSON.stringify(await record(page.id)).includes(
      `/articles/renamed-${suffix}`
    )
  );

  await cms.update({
    collection: "pages",
    data: { _status: "draft" },
    id: page.id,
    overrideAccess: true,
  });
  await drain();
  assert.equal(
    await record(page.id),
    undefined,
    "Unpublished content is removed"
  );
  assert.notEqual(
    await record(page.id, "fr-FR"),
    undefined,
    "Unpublishing one locale preserves another published locale"
  );
  await cms.update({
    collection: "pages",
    data: { _status: "draft" },
    id: page.id,
    overrideAccess: true,
    unpublishAllLocales: true,
  });
  await drain();
  assert.equal(await record(page.id, "fr-FR"), undefined);

  await cms.update({
    collection: "pages",
    data: { _status: "published" },
    id: page.id,
    overrideAccess: true,
  });
  await assert.rejects(
    drainContentSearch({
      delete: double.delete,
      upsert: async () => {
        await yieldTask();
        throw new Error("Simulated provider outage");
      },
    }),
    /Simulated provider outage/u
  );
  const pendingEvents = await cms.count({
    collection: "search-events",
    overrideAccess: true,
  });
  assert.ok(
    pendingEvents.totalDocs > 0,
    "Failed delivery retained its queue event"
  );
  if (local) {
    const blocked = verificationSignal();
    const started = verificationSignal();
    const first = drainContentSearch({
      delete: double.delete,
      upsert: async (documents) => {
        started.resolve();
        await blocked.promise;
        await double.upsert(documents);
      },
    });
    await started.promise;
    try {
      const concurrent = await drainContentSearch(double);
      assert.deepEqual(
        concurrent,
        { drained: 0, remaining: true },
        "Concurrent workers cannot reorder writes"
      );
    } finally {
      blocked.resolve();
      await first;
    }
  }
  await drain();
  assert.notEqual(await record(page.id), undefined);

  const transactionID = await cms.db.beginTransaction();
  assert.ok(transactionID !== null);
  const rolledBack = await cms.create({
    collection: "pages",
    data: {
      _status: "published",
      kind: "article",
      slug: `articles/rollback-${suffix}`,
      title: "Must roll back",
    },
    overrideAccess: true,
    req: { transactionID },
  });
  const queued = await cms.count({
    collection: "search-events",
    overrideAccess: true,
    where: { documentId: { equals: rolledBack.id } },
  });
  assert.equal(
    queued.totalDocs,
    0,
    "Uncommitted indexing events are invisible"
  );
  await cms.db.rollbackTransaction(transactionID);
  await drain();
  assert.equal(await record(rolledBack.id), undefined);

  if (local) {
    const before = await cms.findByID({
      collection: "pages",
      id: page.id,
      overrideAccess: true,
    });
    const versions = await cms.countVersions({
      collection: "pages",
      overrideAccess: true,
      where: { parent: { equals: page.id } },
    });
    const document: ContentSearchDocument = {
      contentCard: {
        id: String(rolledBack.id),
        path: "/stale",
        summary: "",
        title: "Missed deletion",
      },
      locales: ["en-US"],
      objectID: contentObjectID(rolledBack.id, "en-US"),
    };
    const foreignID = `another-cms:${suffix}`;
    records.set(document.objectID, document);
    records.set(`${document.objectID}:obsolete`, {
      ...document,
      objectID: `${document.objectID}:obsolete`,
    });
    records.set(foreignID, { ...document, objectID: foreignID });
    const result = await reindexContentSearch({ batchSize: 2 }, double);
    assert.ok(
      result.drained > 2,
      "Reindex processes multiple queue batches itself"
    );
    assert.ok(result.pruned >= 2, "Reindex repairs missing deletion events");
    assert.equal(records.has(document.objectID), false);
    assert.equal(records.has(`${document.objectID}:obsolete`), false);
    assert.equal(
      records.has(foreignID),
      true,
      "Foreign CMS records survive reconciliation"
    );
    const after = await cms.findByID({
      collection: "pages",
      id: page.id,
      overrideAccess: true,
    });
    assert.equal(
      after.updatedAt,
      before.updatedAt,
      "Reindex does not resave CMS entries"
    );
    const afterVersions = await cms.countVersions({
      collection: "pages",
      overrideAccess: true,
      where: { parent: { equals: page.id } },
    });
    assert.equal(
      afterVersions.totalDocs,
      versions.totalDocs,
      "Reindex creates no editorial versions"
    );
    const preview = await cleanupContentSearch(
      "clear",
      { dryRun: true, ids: [page.id] },
      double
    );
    assert.ok(preview.matched > 0);
    assert.equal(preview.deleted, 0);
    assert.notEqual(await record(page.id), undefined);
    const cleared = await cleanupContentSearch(
      "clear",
      { batchSize: 2, ids: [page.id] },
      double
    );
    assert.equal(cleared.deleted, preview.matched);
    assert.equal(await record(page.id), undefined);
    assert.equal(records.has(foreignID), true);
    await reindexContentSearch({ batchSize: 2, ids: [page.id] }, double);
    assert.notEqual(
      await record(page.id),
      undefined,
      "Selected reindex restores cleared content"
    );
    const selectedMissing = await reindexContentSearch(
      { ids: [rolledBack.id] },
      double
    );
    assert.equal(
      selectedMissing.queued,
      1,
      "A missing selected document can reconcile its stale records"
    );
  }

  await cms.delete({ collection: "pages", id: page.id, overrideAccess: true });
  ids.splice(0, 1);
  await drain();
  assert.equal(await record(page.id), undefined, "Deleted article is removed");
  console.log(
    local
      ? "PostgreSQL content indexing checks passed with a delivery double."
      : "Live PostgreSQL and Algolia content indexing checks passed."
  );
} catch (error) {
  console.error("Content indexing verification failed", error);
  process.exitCode = 1;
} finally {
  for (const id of ids) {
    await cms.delete({ collection: "pages", id, overrideAccess: true });
  }
  await drain();
  // A local double must not consume the real deployment's required backfill.
  if (local) {
    await queueContentBackfill();
  }
  await cms.destroy();
  process.exit(process.exitCode ?? 0);
}
