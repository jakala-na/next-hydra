import "server-only";
import { RegistrationHttpApi } from "@repo/company-registration/http/registration-api";
import { Config, Context, Effect, Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { HttpApiClient } from "effect/http-api";

import {
  classifyRegistrationResponse,
  exposeRegistrationResponseError,
} from "./registration-http-response-error";

const TRAILING_SLASH_PATTERN = /\/$/u;

const resolveApiBaseUrl = (baseUrl?: string) => {
  if (baseUrl !== undefined) {
    return Effect.succeed(baseUrl.replace(TRAILING_SLASH_PATTERN, ""));
  }

  return Config.String("NEXT_PUBLIC_API_URL").pipe(
    Effect.map((value) => {
      const url = new URL(value);
      if (!["https:", "http:"].includes(url.protocol)) {
        throw new Error("Registration API URL must use HTTP or HTTPS");
      }
      return value.replace(TRAILING_SLASH_PATTERN, "");
    }),
    Effect.orDie
  );
};

export const makeRegistrationRestClient = Effect.fn(
  "AdminRegistrationRestClient.make"
)(function* makeRegistrationRestClientEffect(
  accessToken?: string,
  baseUrl?: string
) {
  const resolvedBaseUrl = yield* resolveApiBaseUrl(baseUrl);

  return yield* HttpApiClient.make(RegistrationHttpApi, {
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
    Effect.provide(FetchHttpClient.layer)
  );
});

export type RegistrationHttpApiClient = Effect.Success<
  ReturnType<typeof makeRegistrationRestClient>
>;

export class RegistrationClient extends Context.Service<
  RegistrationClient,
  RegistrationHttpApiClient
>()("@repo/admin/RegistrationClient") {}

export const registrationClientLayer = (
  accessToken?: string,
  baseUrl?: string
): Layer.Layer<RegistrationClient> =>
  Layer.effect(
    RegistrationClient,
    makeRegistrationRestClient(accessToken, baseUrl)
  );

export { RegistrationHttpResponseError } from "./registration-http-response-error";
