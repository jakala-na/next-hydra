export interface ContentDeliveryResult {
  drained: number;
  remaining: boolean;
  error?: string;
}

export interface ContentDeliveryFailure {
  cause: unknown;
}

export async function runContentDeliveries({
  expireCache,
  deliveries,
  reportFailure,
}: {
  expireCache: () => Promise<ContentDeliveryResult>;
  deliveries: readonly (() => Promise<ContentDeliveryResult>)[];
  reportFailure: (failure: ContentDeliveryFailure) => void | Promise<void>;
}) {
  const cache = await expireCache();
  const search: ContentDeliveryResult[] = [];
  // Each committed queue is independent; a failed connector must not abort
  // cache expiration or prevent another connector from making progress.
  /* oxlint-disable no-await-in-loop -- Committed deliveries run in order. */
  for (const deliver of deliveries) {
    try {
      search.push(await deliver());
    } catch (error) {
      await reportFailure({ cause: error });
      search.push({
        drained: 0,
        error: "Content search delivery failed",
        remaining: true,
      });
    }
  }
  return {
    ...cache,
    remaining: cache.remaining || search.some((result) => result.remaining),
    search,
  };
}
