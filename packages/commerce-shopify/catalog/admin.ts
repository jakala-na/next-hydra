import { Effect, Schema } from "effect";
import { HttpClient, HttpClientError, HttpClientRequest } from "effect/http";
import { DestinationError } from "migrate-sdk";

import { shopifyAdminHttpClientLayer } from "../admin/http-client";
import type { CatalogSettings } from "./destination";

const fail = (message: string) => new DestinationError({ message });
export const makeCatalogAdmin = (
  settingsSource: Effect.Effect<
    Pick<CatalogSettings, "domain" | "token">,
    DestinationError
  >,
  fetchApi: typeof fetch = globalThis.fetch
) => {
  const client = HttpClient.HttpClient.pipe(
    Effect.provide(shopifyAdminHttpClientLayer(fetchApi))
  );
  const request = Effect.fn("ShopifyCatalog.request")(function* (
    operation: string,
    query: string,
    variables: Readonly<Record<string, Schema.Json>> = {}
  ) {
    const settings = yield* settingsSource;
    const body = yield* Effect.gen(function* () {
      const http = HttpClient.filterStatusOk(yield* client);
      const httpRequest = yield* HttpClientRequest.bodyJson(
        HttpClientRequest.post(
          `https://${settings.domain}/admin/api/2026-10/graphql.json`
        ).pipe(
          HttpClientRequest.setHeader("x-shopify-access-token", settings.token)
        ),
        { query, variables }
      );
      const response = yield* http.execute(httpRequest);
      return yield* response.text;
    }).pipe(
      Effect.timeout("30 seconds"),
      Effect.mapError((error) => {
        const status = HttpClientError.isHttpClientError(error)
          ? error.response?.status
          : undefined;
        let detail =
          "Admin request failed. Check connectivity, app access and API limits.";
        if (status === 401) {
          detail =
            "Admin authentication failed. Check the app installation and SHOPIFY_ADMIN_CLIENT_ID/SHOPIFY_ADMIN_CLIENT_SECRET, or the separately supplied SHOPIFY_ADMIN_ACCESS_TOKEN.";
        } else if (status === 403) {
          detail =
            "Admin access denied. Check the app installation and granted API scopes.";
        }
        return fail(
          `${operation}: Shopify${status === undefined ? "" : ` HTTP ${status}`}: ${detail}`
        );
      })
    );
    const envelope = yield* Schema.decodeUnknownEffect(
      Schema.fromJsonString(
        Schema.Struct({
          data: Schema.optionalKey(
            Schema.NullOr(Schema.Record(Schema.String, Schema.Json))
          ),
          errors: Schema.optionalKey(
            Schema.Array(Schema.Struct({ message: Schema.String }))
          ),
        })
      )
    )(body).pipe(
      Effect.mapError(() => fail(`${operation}: invalid Admin response`))
    );
    if (
      (envelope.errors?.length ?? 0) > 0 ||
      envelope.data === null ||
      envelope.data === undefined
    ) {
      const messages = envelope.errors
        ?.map(({ message }) => message.split(settings.token).join("[REDACTED]"))
        .join("; ");
      return yield* fail(
        `${operation}: Shopify rejected the GraphQL request${messages ? `: ${messages}` : ""}`
      );
    }
    return envelope.data;
  });
  const mutation = Effect.fn("ShopifyCatalog.mutation")(function* (
    operation: string,
    query: string,
    variables: Readonly<Record<string, Schema.Json>>
  ) {
    const data = yield* request(operation, query, variables);
    const payload = yield* Schema.decodeUnknownEffect(
      Schema.Record(Schema.String, Schema.Json)
    )(data[operation]).pipe(
      Effect.mapError(() => fail(`${operation}: missing mutation result`))
    );
    const errors = yield* Schema.decodeUnknownEffect(
      Schema.Array(Schema.Struct({ message: Schema.String }))
    )(payload.userErrors).pipe(
      Effect.mapError(() => fail(`${operation}: invalid mutation errors`))
    );
    if (errors.length > 0) {
      return yield* fail(
        `${operation}: ${errors.map(({ message }) => message).join("; ")}`
      );
    }
    return payload;
  });
  return { mutation, request };
};

export type CatalogAdmin = ReturnType<typeof makeCatalogAdmin>;
