const SERVICE_UNAVAILABLE = 503;
const MAX_ATTEMPTS = 3;

/** Mutations and single-use editor assertions must never be replayed. */
export const fetchDrupal: typeof fetch = async (input, init) =>
  await globalThis.fetch(input, init);

/** For reads and OAuth client credentials only. A cold container can return 503. */
export const fetchDrupalRead: typeof fetch = async (input, init) => {
  if (init?.body instanceof ReadableStream) {
    return await fetchDrupal(input, init);
  }
  async function attempt(remaining: number): Promise<Response> {
    const response = await globalThis.fetch(
      input instanceof Request ? input.clone() : input,
      init
    );
    if (response.status !== SERVICE_UNAVAILABLE || remaining === 1) {
      return response;
    }
    await response.body?.cancel();
    return await attempt(remaining - 1);
  }
  return await attempt(MAX_ATTEMPTS);
};
