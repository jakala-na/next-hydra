import { relatedPreviewOrigin } from "@repo/next-config/keys";
import { Config, Context, Effect, Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { HttpApiClient } from "effect/http-api";

import { RegistrationReviewApi } from "./registration-api";
import {
  classifyRegistrationResponse,
  exposeRegistrationResponseError,
} from "./response-error";

const TRAILING_SLASH_PATTERN = /\/$/u;

export const resolveRegistrationApiBaseUrl = (
  baseUrl?: string,
  publicUrl: Effect.Effect<
    string | undefined,
    Config.ConfigError
  > = Config.String("NEXT_PUBLIC_API_URL").pipe(Config.withDefault(""))
) => {
  if (baseUrl !== undefined) {
    return Effect.succeed(baseUrl.replace(TRAILING_SLASH_PATTERN, ""));
  }

  return Effect.gen(function* () {
    const internalUrl = yield* Config.String("API_INTERNAL_URL").pipe(
      Config.withDefault("")
    );
    const value =
      internalUrl.trim() ||
      relatedPreviewOrigin("RELATED_API_PROJECT_ID") ||
      (yield* Config.String("REGISTRATION_API_URL").pipe(
        Config.withDefault("")
      )).trim() ||
      (yield* publicUrl)?.trim();
    if (!value) {
      return yield* Effect.die(
        new Error(
          "Configure API_INTERNAL_URL or REGISTRATION_API_URL for registration. NEXT_PUBLIC_API_URL is also supported for existing workspaces."
        )
      );
    }
    const url = URL.parse(value);
    if (!url || !["https:", "http:"].includes(url.protocol)) {
      return yield* Effect.die(
        new Error("Registration API URL must use HTTP or HTTPS")
      );
    }
    return value.replace(TRAILING_SLASH_PATTERN, "");
  }).pipe(Effect.orDie);
};

export const makeRegistrationRestClient = Effect.fn(
  "AdminRegistrationRestClient.make"
)(function* makeRegistrationRestClientEffect(
  accessToken?: string,
  baseUrl?: string,
  fetcher: typeof fetch = fetch
) {
  const resolvedBaseUrl = yield* resolveRegistrationApiBaseUrl(baseUrl);

  return yield* HttpApiClient.make(RegistrationReviewApi, {
    baseUrl: resolvedBaseUrl,
    transformClient: HttpClient.mapRequest((request) => {
      const acceptedRequest = HttpClientRequest.acceptJson(request);

      return accessToken === undefined
        ? acceptedRequest
        : HttpClientRequest.bearerToken(acceptedRequest, accessToken);
    }),
    transformResponse: classifyRegistrationResponse,
  }).pipe(
    Effect.map((client) => ({
      registrations: {
        approve: (
          request: Omit<
            NonNullable<
              Parameters<typeof client.registrations.approve>[number]
            >,
            "responseMode"
          >
        ) =>
          exposeRegistrationResponseError(
            client.registrations.approve({
              ...request,
              responseMode: "decoded-only",
            })
          ),
        get: (
          request: Omit<
            NonNullable<Parameters<typeof client.registrations.get>[number]>,
            "responseMode"
          >
        ) =>
          exposeRegistrationResponseError(
            client.registrations.get({
              ...request,
              responseMode: "decoded-only",
            })
          ),
        list: (
          request: Omit<
            NonNullable<Parameters<typeof client.registrations.list>[number]>,
            "responseMode"
          >
        ) =>
          exposeRegistrationResponseError(
            client.registrations.list({
              ...request,
              responseMode: "decoded-only",
            })
          ),
        reject: (
          request: Omit<
            NonNullable<Parameters<typeof client.registrations.reject>[number]>,
            "responseMode"
          >
        ) =>
          exposeRegistrationResponseError(
            client.registrations.reject({
              ...request,
              responseMode: "decoded-only",
            })
          ),
        revokeInvitation: (
          request: Omit<
            NonNullable<
              Parameters<typeof client.registrations.revokeInvitation>[number]
            >,
            "responseMode"
          >
        ) =>
          exposeRegistrationResponseError(
            client.registrations.revokeInvitation({
              ...request,
              responseMode: "decoded-only",
            })
          ),
      },
    })),
    Effect.provide(FetchHttpClient.layer),
    Effect.provideService(FetchHttpClient.Fetch, fetcher)
  );
});

export type RegistrationHttpApiClient = Effect.Success<
  ReturnType<typeof makeRegistrationRestClient>
>;

export class RegistrationClient extends Context.Service<
  RegistrationClient,
  RegistrationHttpApiClient
>()("@repo/company-registration/RegistrationClient") {}

export const registrationClientLayer = (
  accessToken?: string,
  baseUrl?: string,
  fetcher: typeof fetch = fetch
): Layer.Layer<RegistrationClient> =>
  Layer.effect(
    RegistrationClient,
    makeRegistrationRestClient(accessToken, baseUrl, fetcher)
  );

export { RegistrationHttpResponseError } from "./response-error";
