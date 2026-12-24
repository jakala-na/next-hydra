import "server-only";
import {
  createClient,
  fetchExchange,
  makeOperation,
  mapExchange,
} from "@urql/core";
import { persistedExchange } from "@urql/exchange-persisted";

import { getDrupalAccessToken } from "./auth";
import type { DrupalAccessMode } from "./auth";
import { fetchDrupal, fetchDrupalRead } from "./fetch-drupal";
import { getDrupalGraphqlUri, keys } from "./keys";

const clients = new Map<DrupalAccessMode, ReturnType<typeof createClient>>();

function createAuthenticatedFetch(
  mode: DrupalAccessMode,
  transport: typeof fetch
): typeof fetch {
  return async function fetchWithDrupalAuth(input, init) {
    const headers = new Headers(
      input instanceof Request ? input.headers : undefined
    );
    for (const [name, value] of new Headers(init?.headers)) {
      headers.set(name, value);
    }
    headers.set("authorization", await getDrupalAccessToken(mode));

    return await transport(input, { ...init, headers });
  };
}

const fetchAuthenticatedQuery = createAuthenticatedFetch(
  "viewer",
  fetchDrupalRead
);

const fetchPublishedQuery: typeof fetch = async (input, init) => {
  // Registration, long URLs and servers without APQ use the viewer token.
  if (init?.method !== "GET") {
    return await fetchAuthenticatedQuery(input, init);
  }

  const response = await fetchDrupalRead(input, init);
  // Older installations deny anonymous GraphQL. Tell URQL to retry with
  // the full query and use authenticated POSTs for the rest of this client.
  if ([401, 403, 405].includes(response.status)) {
    await response.body?.cancel();
    return Response.json({
      errors: [{ message: "PersistedQueryNotSupported" }],
    });
  }
  return response;
};

export function graphqlClient(
  preview = false
): ReturnType<typeof createClient> {
  const mode: DrupalAccessMode = preview ? "previewer" : "viewer";
  const cached = clients.get(mode);
  if (cached) {
    return cached;
  }

  const queryFetch = preview
    ? createAuthenticatedFetch("previewer", fetchDrupalRead)
    : fetchPublishedQuery;
  const client = createClient({
    exchanges: [
      ...(preview ? [] : [persistedExchange()]),
      mapExchange({
        onOperation(operation) {
          if (operation.kind !== "query") {
            return operation;
          }
          // Only hash lookups belong in URLs. A miss includes query text,
          // and preview variables can contain private tokens.
          const persisted = operation.extensions?.persistedQuery;
          return makeOperation(operation.kind, operation, {
            ...operation.context,
            fetch: queryFetch,
            preferGetMethod:
              !preview && persisted && !persisted.miss
                ? "within-url-limit"
                : false,
          });
        },
      }),
      fetchExchange,
    ],
    fetch: createAuthenticatedFetch(mode, fetchDrupal),
    url: getDrupalGraphqlUri(keys()),
  });
  clients.set(mode, client);
  return client;
}
