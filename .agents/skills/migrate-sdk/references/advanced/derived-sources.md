# Complex and derived sources

## Choose the item before choosing the source

Start with the write and retry boundary. Import a Product by product key. If each Product Selection membership can be added independently, give each pair of selection key and product key its own item. If the destination replaces an entire selection in one write, give that selection one item with its complete membership list.

Reuse a configured source when definitions need the same payload, identity, and change detection. Each definition still gets its own progress and tracking records. When the writes have different inputs, share the file or fetcher and give each definition a selection that matches its work. Use `SourceIdentity.tuple` for composite identities such as SKU and supply Channel. Keep the key stable across edits to quantities, labels, and row order. [Source identities and versions](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/learn/items.mdx)

## Select from a shared document

Use `DocumentFetchers.fileText` and `DocumentParsers.json(DocumentSchema)` for a JSON file. Use `selector.item` to select a collection from the document schema. Add `selector.parent` when a nested item needs the parent to derive its key or payload. A nested selection supplies `{ parent, item }` to the pipeline. Build computed rows in the fetcher and select them from the resulting schema.

With `version: { kind: "content-hash" }`, the adapter versions the whole selected payload, including the selected parent. If a stock write needs only the product key, SKU, and quantity, project those fields into stock rows in the fetcher. That keeps a Product title edit from making the stock item eligible. Preserve source order when it affects the write. [Document selection contract](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/learn/sources.mdx#configured-sources-and-adapter-responsibilities) · [Shared document with parent and child selectors](https://github.com/asgorobets/migrate-sdk/blob/b431a33/packages/migrate-sdk/examples/document-source/companies-document-source.ts)

## Join the inputs during a source read

Choose which input determines the set of items. For example, stock assignments may select the SKUs and Channels, while the catalog supplies product keys and quantities. Decode each input with its Effect Schema, join by stable domain keys, and return the projected rows from `DocumentFetchers.effect`. Validate the joined document with `DocumentParsers.schema`. Keep destination mapping and lookups of migrated native IDs in `process`.

Decide what happens when a join key is duplicated or a required record is missing. Return a `SourceError` if the fetch cannot supply a trustworthy document. If a missing value is valid, represent that case explicitly in the payload. If a bad join should fail only one item, emit a schema-valid item carrying its stable identity and enough information for `process` to fail it. An unavailable input is a failed read. [SDK join walkthrough](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/cookbook/combine-api-sources.mdx) · [Complete SDK join example](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/examples/api-combined-source.ts)

Here `readInventoryRows` is a reusable Effect that reads, decodes, and joins the authored inputs each time it runs. It returns rows that match `InventoryRow` and reports source failures as `SourceError`.

```ts
import { Effect, Schema } from "effect";
import { SourceIdentity } from "migrate-sdk";
import {
  DocumentFetchers,
  DocumentParsers,
  DocumentSource,
} from "migrate-sdk/sources/document";

import { readInventoryRows } from "./inventory-inputs.ts";

const InventoryRow = Schema.Struct({
  productKey: Schema.NonEmptyString,
  sku: Schema.NonEmptyString,
  supplyChannelKey: Schema.NonEmptyString,
  quantity: Schema.Int,
});
const InventoryDocument = Schema.Struct({
  inventory: Schema.Array(InventoryRow),
});

export const inventorySource = DocumentSource.make({
  fetcher: DocumentFetchers.effect({
    cursorSchema: Schema.Null,
    read: () =>
      readInventoryRows.pipe(
        Effect.map((inventory) => ({ resource: { inventory } }))
      ),
  }),
  parser: DocumentParsers.schema("catalog-inventory", InventoryDocument),
  selector: { item: (document) => document.inventory },
  identity: {
    id: "inventory-by-channel-and-sku@v1",
    schema: SourceIdentity.tuple([
      SourceIdentity.part("supplyChannelKey", Schema.NonEmptyString),
      SourceIdentity.part("sku", Schema.NonEmptyString),
    ]),
    key: ({ item }) => [item.supplyChannelKey, item.sku] as const,
  },
  lookup: { kind: "scan" },
  version: { kind: "content-hash" },
});
```

## Make discovery and retry agree

Discovery and lookup by identity must reconstruct the same payload, key, and version from the same source state. Use scan lookup for a small document. For a large join, page the input that defines membership, fetch the matching secondary records for each page, and use direct lookup to reconstruct a single item through the same join rules.

A JSON document is decoded as a unit. `batchSize` limits the SDK's item window within the document. Page or shard the fetcher's input to bound how much data each read decodes. For a mutable document, use the resource fingerprint supplied by `fileText` or return a fingerprint from the custom fetcher. The adapter restarts the current resource when its fingerprint changes after a checkpoint. The resource fingerprint protects cursor position. Item versions decide which writes to repeat. [Cursor windows and lookup](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/learn/sources.mdx#discovery-and-identity-lookup) · [Document cursor implementation](https://github.com/asgorobets/migrate-sdk/blob/b431a33/packages/migrate-sdk/src/sources/document/document-source.ts#L1183-L1206)

Use full discovery when a change to a secondary input can affect an earlier item. A completed full traversal clears its checkpoint. If a run stops partway and an earlier page changes, use `--rescan` to revisit it. Use incremental discovery only when the cursor can discover changes in every contributing input. If the join needs a consistent view across sources, read exports from the same revision or use a snapshot token that covers both inputs.

Verify an edit confined to a secondary input, a lookup by the derived key, and a resumed read after the input changes. Confirm that the affected item becomes eligible and unchanged items keep their versions. [Running migrations](../running-migrations.md)
