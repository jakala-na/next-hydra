import { AsyncLocalStorage } from "node:async_hooks";

export const deliveryCandidates = new AsyncLocalStorage<Set<number>>();

export async function withPendingContent<T>(
  run: () => Promise<T>,
  flush: (ids: readonly number[]) => void
) {
  if (deliveryCandidates.getStore()) {
    return await run();
  }
  const ids = new Set<number>();
  try {
    return await deliveryCandidates.run(ids, run);
  } finally {
    // A bulk mutation can partially commit. Search only drains committed entries.
    if (ids.size) {
      flush([...ids]);
    }
  }
}
