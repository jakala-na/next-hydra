import { describe, expect, it } from "vitest";

import {
  createDrupalTokenProvider,
  DrupalAuthenticationError,
} from "./auth.ts";

const credentials = {
  previewer: { clientId: "preview-id", clientSecret: "preview-secret" },
  viewer: { clientId: "viewer-id", clientSecret: "viewer-secret" },
} as const;
const TOKEN_REFRESH_TIME_MS = 31_000;
const UNAUTHORIZED_STATUS = 401;

describe("Drupal OAuth token provider", () => {
  it("selects credentials by access mode and caches valid tokens", async () => {
    const requestBodies: string[] = [];
    const requestCacheModes: (RequestCache | undefined)[] = [];
    const fetchImplementation: typeof fetch = async (_input, init) => {
      requestBodies.push(await new Response(init?.body).text());
      requestCacheModes.push(init?.cache);
      return await Promise.resolve(
        Response.json({
          access_token: `token-${requestBodies.length}`,
          expires_in: 300,
          token_type: "Bearer",
        })
      );
    };
    const token = createDrupalTokenProvider({
      authUri: "https://drupal.example/oauth/token",
      credentials,
      fetchImplementation,
    });

    await expect(token("viewer")).resolves.toBe("Bearer token-1");
    await expect(token("viewer")).resolves.toBe("Bearer token-1");
    await expect(token("previewer")).resolves.toBe("Bearer token-2");

    expect(requestCacheModes).toStrictEqual(["no-store", "no-store"]);
    expect(
      requestBodies.map((body) => new URLSearchParams(body).get("client_id"))
    ).toStrictEqual(["viewer-id", "preview-id"]);
  });

  it("refreshes tokens before they expire", async () => {
    let currentTime = 0;
    let requestCount = 0;
    const fetchImplementation: typeof fetch = async () => {
      requestCount += 1;
      return await Promise.resolve(
        Response.json({
          access_token: `token-${requestCount}`,
          expires_in: 60,
          token_type: "Bearer",
        })
      );
    };
    const token = createDrupalTokenProvider({
      authUri: "https://drupal.example/oauth/token",
      credentials,
      fetchImplementation,
      now: () => currentTime,
    });

    await expect(token("viewer")).resolves.toBe("Bearer token-1");
    currentTime = TOKEN_REFRESH_TIME_MS;
    await expect(token("viewer")).resolves.toBe("Bearer token-2");
  });

  it("never repeats a token request, which Next.js would replay", async () => {
    let currentTime = 0;
    const requests: string[] = [];
    const fetchImplementation: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      requests.push(JSON.stringify([...request.headers, await request.text()]));
      return Response.json({ access_token: "token", expires_in: 60 });
    };
    const token = createDrupalTokenProvider({
      authUri: "https://drupal.example/oauth/token",
      credentials,
      fetchImplementation,
      now: () => currentTime,
    });

    await token("viewer");
    currentTime = TOKEN_REFRESH_TIME_MS;
    await token("viewer");

    expect(requests).toHaveLength(2);
    expect(requests[0]).not.toBe(requests[1]);
  });

  it("reports OAuth failures without exposing credentials", async () => {
    const fetchImplementation: typeof fetch = async () =>
      await Promise.resolve(
        Response.json(
          {
            error: "invalid_client",
            error_description: "Client authentication failed",
          },
          { status: UNAUTHORIZED_STATUS }
        )
      );
    const token = createDrupalTokenProvider({
      authUri: "https://drupal.example/oauth/token",
      credentials,
      fetchImplementation,
    });

    await expect(token("viewer")).rejects.toStrictEqual(
      new DrupalAuthenticationError(
        "Client authentication failed",
        UNAUTHORIZED_STATUS
      )
    );
  });
});
