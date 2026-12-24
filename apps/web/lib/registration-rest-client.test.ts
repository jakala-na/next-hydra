import { StoreKey } from "@repo/commerce-core/store";
import { RegistrationId } from "@repo/company-registration";
import { CreateRegistrationRequest } from "@repo/company-registration/http/registration-api";
import { RegistrationApiErrorFailure } from "@repo/company-registration/public-errors";
import { ConfigProvider, Effect, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { describe, expect, it, vi } from "vitest";

import {
  makeRegistrationRestClient,
  RegistrationHttpResponseError,
} from "./registration-rest-client";

const API_BASE_URL = "http://registration.test";

// oxlint-disable-next-line anti-slop/no-module-mocking, vitest/prefer-import-in-mock -- The application's environment is validated on import; this test needs one value from it.
vi.mock("@/env", () => ({
  env: { NEXT_PUBLIC_API_URL: "https://public-api.test" },
}));

const request = new CreateRegistrationRequest({
  address: {
    city: "New York",
    country: "US",
    postalCode: "10001",
    region: "NY",
    streetName: "1 Main Street",
  },
  companyName: "Hydra Supply",
  companyPhone: "555-0100",
  contactFirstName: "Ada",
  contactLastName: "Lovelace",
  email: "ada@example.com",
  vatId: "US123",
});

const createRegistration = (baseUrl?: string) =>
  Effect.gen(function* createRegistrationEffect() {
    const client = yield* makeRegistrationRestClient(undefined, baseUrl);

    return yield* client.registrations.create({
      headers: { "x-context-locale": "en-US" },
      payload: request,
    });
  });

const runCreate = async (fetch: typeof globalThis.fetch) =>
  await Effect.runPromise(
    createRegistration(API_BASE_URL).pipe(
      Effect.provideService(FetchHttpClient.Fetch, fetch)
    )
  );

const runCreateError = async (fetch: typeof globalThis.fetch) =>
  await Effect.runPromise(
    createRegistration(API_BASE_URL).pipe(
      Effect.flip,
      Effect.provideService(FetchHttpClient.Fetch, fetch)
    )
  );

const fetchResponse =
  (response: Response): typeof globalThis.fetch =>
  async () =>
    await Promise.resolve(response);

const failedFetch: typeof globalThis.fetch = async () =>
  await Promise.reject(new TypeError("fetch failed"));

describe("registration REST client", () => {
  it.each([
    {
      baseUrl: API_BASE_URL,
      expectedOrigin: API_BASE_URL,
      internalUrl: "http://internal-api.test/",
    },
    {
      baseUrl: undefined,
      expectedOrigin: "http://internal-api.test",
      internalUrl: "http://internal-api.test/",
    },
    {
      baseUrl: undefined,
      expectedOrigin: "https://public-api.test",
      internalUrl: undefined,
    },
  ])(
    "routes to $expectedOrigin",
    async ({ baseUrl, expectedOrigin, internalUrl }) => {
      const fetch = vi.fn<typeof globalThis.fetch>(
        fetchResponse(
          Response.json(
            {
              registrationId: RegistrationId.make("registration-1"),
              status: "awaiting_approval",
              storeKey: StoreKey.make("default-store"),
            },
            { status: 201 }
          )
        )
      );

      await Effect.runPromise(
        createRegistration(baseUrl).pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromUnknown(
              internalUrl === undefined ? {} : { API_INTERNAL_URL: internalUrl }
            )
          ),
          Effect.provideService(FetchHttpClient.Fetch, fetch)
        )
      );

      const [input = ""] = fetch.mock.calls[0] ?? [];
      expect(new Request(input).url).toBe(
        `${expectedOrigin}/api/storefront/registrations`
      );
    }
  );

  it("classifies a success response that violates its schema", async () => {
    const fetch = fetchResponse(
      Response.json(
        {
          registrationId: RegistrationId.make("registration-1"),
          status: "awaiting_approval",
        },
        {
          status: 201,
        }
      )
    );

    const error = await runCreateError(fetch);

    expect(error).toBeInstanceOf(RegistrationHttpResponseError);
    if (!(error instanceof RegistrationHttpResponseError)) {
      throw new TypeError("Expected a classified registration response error");
    }
    expect(Schema.isSchemaError(error.cause)).toBeTruthy();
  });

  it("preserves a declared public API error", async () => {
    const publicError = RegistrationApiErrorFailure.make({
      message: "Registration is temporarily unavailable.",
      retryAfterSeconds: 17,
    });
    const fetch = fetchResponse(
      Response.json(publicError, {
        status: 503,
      })
    );

    const error = await runCreateError(fetch);

    expect(error).toStrictEqual(publicError);
  });

  it("leaves a pre-response transport failure as an HTTP client error", async () => {
    const error = await runCreateError(failedFetch);

    expect(error).toMatchObject({
      _tag: "HttpClientError",
      reason: { _tag: "TransportError" },
    });
    expect(error).not.toBeInstanceOf(RegistrationHttpResponseError);
  });

  it("decodes a valid success response", async () => {
    const fetch = fetchResponse(
      Response.json(
        {
          registrationId: RegistrationId.make("registration-1"),
          status: "awaiting_approval",
          storeKey: StoreKey.make("default-store"),
        },
        {
          status: 201,
        }
      )
    );

    await expect(runCreate(fetch)).resolves.toMatchObject({
      registrationId: RegistrationId.make("registration-1"),
      status: "awaiting_approval",
      storeKey: StoreKey.make("default-store"),
    });
  });
});
