import { fetchCmsRead } from "@repo/cms-core/fetch-read";
import {
  createClient,
  fetchExchange,
  mapExchange,
  makeOperation,
} from "@urql/core";
import type {
  AnyVariables,
  CombinedError,
  TypedDocumentNode,
} from "@urql/core";
import { persistedExchange } from "@urql/exchange-persisted";
import { isObject } from "effect/Predicate";

export interface GraphqlTarget {
  space: string;
  environment: string;
  token: string;
}

function onlyUnresolvableLinks(error: CombinedError) {
  return (
    !error.networkError &&
    error.graphQLErrors.length > 0 &&
    error.graphQLErrors.every(({ extensions }) => {
      const details = extensions?.contentful;
      return isObject(details) && details.code === "UNRESOLVABLE_LINK";
    })
  );
}

export async function fetchGraphql<Data, Variables extends AnyVariables>(
  { space, environment, token }: GraphqlTarget,
  document: TypedDocumentNode<Data, Variables>,
  variables: NoInfer<Variables>,
  preview: boolean,
  { signal, ...request }: Pick<RequestInit, "signal" | "cache"> = {}
): Promise<Data> {
  const client = createClient({
    exchanges: [
      ...(preview
        ? []
        : [
            persistedExchange(),
            mapExchange({
              onOperation(operation) {
                const persisted = operation.extensions?.persistedQuery;
                return makeOperation(operation.kind, operation, {
                  ...operation.context,
                  preferGetMethod:
                    persisted && !persisted.miss ? "within-url-limit" : false,
                });
              },
            }),
          ]),
      fetchExchange,
    ],
    fetch: async (input, init) => {
      // urql installs its teardown signal after reading fetchOptions.
      const response = await fetchCmsRead(input, {
        ...init,
        signal:
          signal && init?.signal
            ? AbortSignal.any([signal, init.signal])
            : (signal ?? init?.signal),
      });
      if (init?.method === "GET" && response.status === 405) {
        await response.body?.cancel();
        return Response.json({
          errors: [{ message: "PersistedQueryNotSupported" }],
        });
      }
      return response;
    },
    fetchOptions: {
      ...request,
      ...(preview ? { cache: "no-store" as const } : {}),
      headers: {
        Authorization: `Bearer ${token}`,
        // Pages and indexing must agree on locale visibility before field fallback.
        ...(preview ? {} : { "X-Contentful-Locale-Based-Publishing": "true" }),
      },
    },
    preferGetMethod: false,
    requestPolicy: "network-only",
    url: `https://graphql.contentful.com/content/v1/spaces/${encodeURIComponent(space)}/environments/${encodeURIComponent(environment)}`,
  });
  const { data, error } = await client.query<Data, Variables>(
    document,
    variables
  );
  if (
    data === undefined ||
    data === null ||
    (error && !onlyUnresolvableLinks(error))
  ) {
    throw new Error("Contentful could not resolve the editorial query.");
  }
  return data;
}
