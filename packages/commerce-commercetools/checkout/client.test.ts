import { describe, expect, it } from "@effect/vitest";
import { ConfigProvider, Effect, Layer } from "effect";
import { afterEach, vi } from "vitest";

import { CommercetoolsCheckoutClient, checkoutClientLive } from "./client";

type SessionWireResponse = Partial<{
  id: string;
  expiryAt: string;
  state: string;
  metadata: { applicationKey: string };
  activeCart: { cartRef: { id: string } };
  message: string;
}>;

const transport = (sessionResponse: SessionWireResponse, status = 201) => {
  const requests: {
    readonly url: string;
    readonly init: RequestInit | undefined;
  }[] = [];
  // oxlint-disable-next-line require-await -- The SDK test double intentionally returns an asynchronous fixture without external I/O.
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Normalize the native fetch overloads at the fake HTTP boundary.
    const url = typeof input === "string" ? input : new Request(input).url;
    requests.push({ init, url });
    return Response.json(
      url.includes("/oauth/")
        ? { access_token: "token", expires_in: 3600 }
        : sessionResponse,
      { status: url.includes("/oauth/") ? 200 : status }
    );
  });
  vi.stubGlobal("fetch", fetch);
  return requests;
};

describe("Checkout Sessions API", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const config = ConfigProvider.layer(
    ConfigProvider.fromUnknown({
      COMMERCETOOLS_CHECKOUT_APPLICATION_KEY: "application",
      COMMERCETOOLS_CLIENT_ID: "client",
      COMMERCETOOLS_CLIENT_SECRET: "secret",
      COMMERCETOOLS_PROJECT_KEY: "project",
      COMMERCETOOLS_REGION: "us-central1.gcp",
      COMMERCETOOLS_SCOPE: "manage_project:project manage_sessions:project",
    })
  );
  const live = checkoutClientLive.pipe(Layer.provide(config));
  const response = {
    activeCart: { cartRef: { id: "cart" } },
    expiryAt: "2099-01-01T00:00:00Z",
    id: "session",
    metadata: { applicationKey: "application" },
    state: "ACTIVE",
  };

  it.effect(
    "creates sessions on the Sessions API without exposing credentials",
    () => {
      const requests = transport(response);
      return Effect.gen(function* () {
        const client = yield* CommercetoolsCheckoutClient;
        expect(yield* client.createSession("cart")).toEqual({
          expiryAt: response.expiryAt,
          projectKey: "project",
          region: "us-central1.gcp",
          sessionId: "session",
        });
        const sessionRequest = requests.find((request) =>
          request.url.includes("/sessions")
        );
        expect(sessionRequest?.url).toBe(
          "https://session.us-central1.gcp.commercetools.com/project/sessions"
        );
        expect(sessionRequest?.init?.method).toBe("POST");
        expect(sessionRequest?.init?.body).toBe(
          JSON.stringify({
            cart: { cartRef: { id: "cart" } },
            metadata: { applicationKey: "application" },
          })
        );
      }).pipe(Effect.provide(live));
    }
  );

  for (const invalid of [
    {},
    { ...response, activeCart: { cartRef: { id: "other" } } },
    { ...response, metadata: { applicationKey: "other" } },
    { ...response, expiryAt: "1970-01-01T00:00:00Z" },
  ]) {
    it.effect(
      "keeps an invalid or expired session response as an unknown write outcome",
      () => {
        transport(invalid);
        return Effect.gen(function* () {
          const client = yield* CommercetoolsCheckoutClient;
          expect(
            yield* client.createSession("cart").pipe(Effect.flip)
          ).toMatchObject({
            _tag: "CommercetoolsCheckoutSessionOutcomeUnknown",
            recovery: "refresh",
          });
        }).pipe(Effect.provide(live));
      }
    );
  }

  it.effect(
    "does not automatically retry an ambiguous session creation",
    () => {
      const requests = transport(
        { message: "private provider diagnostic" },
        503
      );
      return Effect.gen(function* () {
        const client = yield* CommercetoolsCheckoutClient;
        const error = yield* client.createSession("cart").pipe(Effect.flip);
        expect(error._tag).toBe("CommercetoolsCheckoutSessionOutcomeUnknown");
        expect(JSON.stringify(error)).not.toContain(
          "private provider diagnostic"
        );
        expect(
          requests.filter((request) => request.url.includes("/sessions"))
        ).toHaveLength(1);
      }).pipe(Effect.provide(live));
    }
  );

  it.effect("preserves a rejected cart as a refreshable conflict", () => {
    transport({ message: "invalid cart" }, 409);
    return Effect.gen(function* () {
      const client = yield* CommercetoolsCheckoutClient;
      expect(
        yield* client.createSession("cart").pipe(Effect.flip)
      ).toMatchObject({
        _tag: "CommercetoolsCheckoutCartUnavailable",
        recovery: "refresh",
      });
    }).pipe(Effect.provide(live));
  });
});
