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

Split entities and relationships when they need different dependencies or retries. Channels provision Channels. Stores use their saved references. Business Units use the saved Store reference. Repair a resource through the migration that owns it. For starter data, add declared category links and preserve existing memberships and order hints. A category-only edit should change the membership item's version while leaving the Product item's version stable.

Use a group to select work together. Declare a required dependency when the dependent must wait for it. For example, a catalog group can include stock and Store visibility while allowing Store visibility to run on its own.

In `process`, use `MigrationReferenceLookup` when a write needs a specific prerequisite item. A completed source pass can contain failed items. Check the returned status and use the decoded record directly. Require `migrated` when the write needs a finished result. Accept `needs-update` when the saved reference is sufficient. A customer-scoped permission grant needs the successful identity link between that user and that customer. [Dependencies and reference lookup](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/learn/registries-and-dependencies.mdx)

## Record what happened

A tracking record is the result a successful item exposes to consumers. A destination journal records the writes the destination acknowledged. Use SDK destination helpers that journal their writes. For an operation without one, call `Tracking.recordChange` with a typed descriptor as soon as the write is acknowledged, before the next fallible step. If the definition declares a tracking contract, call `Tracking.setRecord` once after the required work succeeds.

Design for a write that commits just before the response is lost. The SDK saves journal entries with the item outcome, so the next attempt may start without that evidence. Use a stable destination key or provider idempotency to make the write safe to repeat. If the definition supports rollback, compensate using saved evidence of what it created or updated. [Tracking](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/learn/tracking.mdx) · [Rollback](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/learn/rollback.mdx)

If a non-idempotent create needs a reservation, finish validation and lookups before reserving. Release only your attempt's reservation when the provider confirms it rejected the create without writing. If the response is ambiguous, keep the reservation and recover by key. An empty result from an eventually consistent lookup leaves the outcome unresolved.

## Register and plan

Keep the write and the final record visible in `process`. Here `upsertOwnedBook` is a destination helper that verifies ownership, writes by stable key, and journals acknowledged mutations.

```ts
import { Effect, Schema } from "effect";
import {
  MigrationDefinition,
  MigrationDefinitionRegistry,
  Tracking,
} from "migrate-sdk";
import { defineMigrationCliConfig } from "migrate-sdk/cli";
import { bookSource, store, upsertOwnedBook } from "./books.ts";

const books = MigrationDefinition.make({
  id: "books",
  source: bookSource,
  store,
  tracking: Tracking.record({
    id: "book-reference@v1",
    schema: Schema.Struct({ bookId: Schema.NonEmptyString }),
  }),
  process: ({ item }) =>
    Effect.gen(function* () {
      const book = yield* upsertOwnedBook(item);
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
