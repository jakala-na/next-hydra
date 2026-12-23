const SERVICE_UNAVAILABLE = 503;
const MAX_ATTEMPTS = 3;

/** For reads and OAuth client credentials only. A cold container can return 503. */
export const fetchCmsRead: typeof fetch = async (input, init) => {
  if (init?.body instanceof ReadableStream) {
    return await globalThis.fetch(input, init);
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
