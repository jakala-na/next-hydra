import type { ContentSearchDocument } from "./contract";

/** Server-only writes to the selected CMS Content index. */
export interface ContentIndexer {
  readonly upsert: (
    documents: readonly ContentSearchDocument[]
  ) => Promise<void>;
  readonly delete: (objectIDs: readonly string[]) => Promise<void>;
}

/** Server-only inventory for reconciliation; never expose this credential to Search UI. */
export interface ContentIndexMaintenance extends ContentIndexer {
  readonly listObjectIDs: () => Promise<readonly string[]>;
}
