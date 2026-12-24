import { AsyncLocalStorage } from "node:async_hooks";

// Share a single set across nested Local API calls and GraphQL operations.
// Only the committed tracker can authorize delivery of these candidates.
export const deliveryCandidates = new AsyncLocalStorage<Set<number>>();
