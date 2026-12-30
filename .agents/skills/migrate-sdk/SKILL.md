---
name: migrate-sdk
description: Migrate SDK for resumable data imports and backfills. Use when designing or reviewing a migration, or when planning, inspecting, or recovering a run.
---

# Migrate SDK

Use Migrate SDK when an import needs to resume after interruption, skip unchanged records, or retry individual failures. You write the source, mapping, and destination operations in TypeScript with Effect. The SDK decides which items to process and saves their outcomes. [Getting started](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/getting-started.mdx)

## Define the item you want to retry

If one book fails to import, the operator should be able to fix and rerun that book. Make it a source item. The SDK addresses its saved state by the migration definition ID and the encoded source identity.

A source discovers items and reads them again by key. Each item has a payload, a stable identity, and a version. The cursor records where discovery should resume.

Shape the payload around the item's writes. Include every input that can change those writes, including values joined from other sources, and leave unrelated fields out. [Source versions](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/learn/items.mdx#source-versions-and-change-detection)

Let the source adapter derive the version when it can. Omit `version` when the adapter has a suitable default. With `DocumentSource`, set `version: { kind: "content-hash" }` to let it hash the selected payload. `InMemorySource` requires a version per item. Use an upstream revision when it covers all of the item's inputs.

Use `DocumentSource` for authored JSON and decode the document with its Effect Schema. Keep domain keys and values in the file and map them to provider fields in the migration. Reserve `InMemorySource` for fixtures.

## Give every write an owner

A migration definition binds a source, a processing function, and a migration store. The SDK validates the payload and checks saved state before calling `process`. The process maps the decoded payload and calls destination helpers. The store keeps item outcomes, cursors, run history, completion, and locks.

Within one run, the SDK compares store layers by reference and uses one store service for the whole run. Reuse the same layer value across the selected definitions and their dependencies, even when separate layers would point to the same directory. For separate runs that should share progress, use the same persistent backend and namespace. [Migration stores](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/learn/migration-stores.mdx#store-lifetime-and-shared-execution)

Keep commands that share one source item and retry outcome in the same `process`. For example, save an entry and conditionally publish it using the ID and version returned by the save. Include the publication mode in the source version when it changes the intended writes. Split publication out when it has an independent lifecycle, such as publishing the same saved content to a second environment.

Split entities and relationships when they need different dependencies or retries. Channels provision Channels. Stores use their saved references. Business Units use the saved Store reference. Repair a resource through the migration that owns it. For starter data, add declared category links and preserve existing memberships and order hints. A category-only edit should change the membership item's version while leaving the Product item's version stable.

Use a group to select work together. Declare a required dependency when the dependent must wait for it. For example, a catalog group can include stock and Store visibility while allowing Store visibility to run on its own.

## Resolve references

Keep source identity, source version and destination ID separate. Prefer a stable source key and let the provider generate its native ID. Expose the returned ID in the item's tracking record. An unchanged migrated item is skipped. On reprocessing, reuse `previousState.trackingRecord` when available. A content hash can version a row without becoming its destination ID.

Pass results between commands directly. For a forward or reciprocal link, define `stub` on the target migration and request `lookup({ definition, sourceIdentityKey, stub: true })` when an ID is needed. The stub creates a minimal draft and sets its tracking record with the provider's ID. The SDK marks it `needs-update`. The target's normal process fills in that same draft by ID. Keep the stub unpublished. Test both directions of the link and verify exactly one destination entry per source identity.

Use `MigrationReferenceLookup` when another migration owns a value the current write needs, such as a provider-assigned category ID. Consume the decoded record. Require `migrated` for a finished result or accept `needs-update` when the saved identity suffices.

Required dependencies order definitions. A completed pass can contain failed items. Let the SDK record and retry failures per item. Avoid scanning all prerequisites or discarding lookup results just to check success. If incomplete content must stay hidden, document that visibility requirement and check only the relevant items. [Dependencies and reference lookup](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/learn/registries-and-dependencies.mdx)

## Record what happened

A tracking record is the result a successful item exposes to consumers. A destination journal records the writes the destination acknowledged. Use SDK destination helpers that journal their writes. For an operation without one, call `Tracking.recordChange` with a typed descriptor as soon as the write is acknowledged, before the next fallible step. If the definition declares a tracking contract, call `Tracking.setRecord` once after the required work succeeds.

A successful create followed by a failed publish needs recovery even though the final record was never committed. Save acknowledged IDs, including owned children, in a typed journal extension. Read the extension from `previousState.journal` on retry. The standard SDK persists this evidence when the attempt settles. A lost create response or abrupt termination before settlement may leave an untracked resource. Verify the installed SDK in each composition before relying on a checkpoint API. [Tracking](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/learn/tracking.mdx) · [Rollback](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/learn/rollback.mdx)

If a non-idempotent create needs a reservation, finish validation and lookups before reserving. Release only your attempt's reservation when the provider confirms it rejected the create without writing. If the response is ambiguous, keep the reservation and recover by key. An empty result from an eventually consistent lookup leaves the outcome unresolved.

## Register and plan

Here `saveBook` reuses the tracked ID or recovers an acknowledged create from the journal. It stages a newly assigned ID in a journal extension before returning. Both destination helpers journal acknowledged changes. Test that a failed publish retries against the same book and skips unrelated successful items.

```ts
import { Effect, Schema } from "effect";
import {
  MigrationDefinition,
  MigrationDefinitionRegistry,
  Tracking,
} from "migrate-sdk";
import { defineMigrationCliConfig } from "migrate-sdk/cli";

import { bookSource, publishBook, saveBook, store } from "./books.ts";

const books = MigrationDefinition.make({
  id: "books",
  source: bookSource,
  store,
  tracking: Tracking.record({
    id: "book-reference@v1",
    schema: Schema.Struct({ bookId: Schema.NonEmptyString }),
  }),
  process: ({ item }, { previousState }) =>
    Effect.gen(function* () {
      const book = yield* saveBook(item, previousState);
      if (item.published && !book.isCurrentVersionPublished) {
        yield* publishBook(book.id, book.version);
      }
      yield* Tracking.setRecord({ bookId: book.id });
    }),
});

export default defineMigrationCliConfig({
  registry: MigrationDefinitionRegistry.make({ definitions: [books] }),
});
```

Save the registry as `migrate.config.ts`. Preview the intended scope with `pnpm exec migrate run books --with-dependencies --plan`. Read [Running migrations](references/running-migrations.md) when exercising a definition or deciding how to retry, reprocess, or roll back items.

## Advanced

- When definitions share a document, derive child or relationship items, or join inputs, read [Complex and derived sources](references/advanced/derived-sources.md).
- When the destination accepts bulk requests or several admitted items need one shared lookup, read [Batch processing](references/advanced/batch-processing.md) before choosing `processBatch`.
