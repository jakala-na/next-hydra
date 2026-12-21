export { fetchCmsRead as fetchDrupalRead } from "@repo/cms-core/fetch-read";

/** Mutations and single-use editor assertions must never be replayed. */
export const fetchDrupal: typeof fetch = async (input, init) =>
  await globalThis.fetch(input, init);
