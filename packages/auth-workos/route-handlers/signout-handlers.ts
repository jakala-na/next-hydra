export interface SignOutPreparation {
  readonly prepareSignOutForRequest?: (request: Request) => Promise<string>;
}

/** Keep the HTTP workflow independent of the SDK's Next.js redirect control flow. */
export const createSignOutHandlers = (
  prepare: SignOutPreparation["prepareSignOutForRequest"],
  endSession: (options?: { readonly returnTo: string }) => Promise<void>
) => ({
  GET: async () => {
    if (!prepare) {
      await endSession();
      return undefined;
    }
    return new Response(
      '<!doctype html><html lang="en"><meta charset="utf-8"><title>Sign out</title><main><form method="post"><button type="submit">Sign out</button></form></main></html>',
      {
        headers: {
          "cache-control": "private, no-store",
          "content-type": "text/html; charset=utf-8",
        },
      }
    );
  },
  POST: async (request: Request) => {
    if (prepare) {
      const returnTo = await prepare(request);
      await endSession({ returnTo });
    } else {
      await endSession();
    }
  },
});
