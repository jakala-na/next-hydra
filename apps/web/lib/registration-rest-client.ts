import "server-only";
import { resolveRegistrationApiBaseUrl } from "@repo/company-registration/http/client";
import { RegistrationSubmissionApi } from "@repo/company-registration/http/registration-api";
import { Context, Effect, Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { HttpApiClient } from "effect/http-api";

import {
  classifyRegistrationResponse,
  exposeRegistrationResponseError,
} from "./registration-http-response-error";

const publicApiUrl = Effect.promise(async () => {
  const { env } = await import("@/env");
  return env.NEXT_PUBLIC_API_URL;
});

export const makeRegistrationRestClient = Effect.fn(
  "RegistrationRestClient.make"
)(function* makeRegistrationRestClientEffect(
  accessToken?: string,
  baseUrl?: string
) {
  const resolvedBaseUrl = yield* resolveRegistrationApiBaseUrl(
    baseUrl,
    publicApiUrl
  );

  return yield* HttpApiClient.make(RegistrationSubmissionApi, {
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
        create: (
          request: Omit<
            NonNullable<
              Parameters<typeof client.registrationSubmission.create>[number]
            >,
            "responseMode"
          >
        ) =>
          exposeRegistrationResponseError(
            client.registrationSubmission.create({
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
>()("@repo/web/RegistrationClient") {}

export const registrationClientLayer = (
  accessToken?: string,
  baseUrl?: string
): Layer.Layer<RegistrationClient> =>
  Layer.effect(
    RegistrationClient,
    makeRegistrationRestClient(accessToken, baseUrl)
  );

export { RegistrationHttpResponseError } from "./registration-http-response-error";
