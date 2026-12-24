import { z } from "zod";

import { fetchDrupalRead } from "./fetch-drupal.ts";
import { getDrupalAuthUri, keys } from "./keys.ts";
import type { DrupalKeys } from "./keys.ts";

export type DrupalAccessMode = "previewer" | "viewer";

type DrupalCredentials = {
  readonly clientId: string;
  readonly clientSecret: string;
};

type TokenCacheEntry = {
  readonly authorization: string;
  readonly expiresAt: number;
};

type DrupalTokenProviderOptions<Mode extends DrupalAccessMode> = {
  readonly authUri: string;
  readonly credentials: Readonly<Record<Mode, DrupalCredentials>>;
  readonly fetchImplementation?: typeof fetch;
  readonly now?: () => number;
};

const TOKEN_EXPIRY_SKEW_MS = 30_000;
const DEFAULT_TOKEN_LIFETIME_SECONDS = 300;
const MILLISECONDS_PER_SECOND = 1000;

export class DrupalAuthenticationError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "DrupalAuthenticationError";
    this.status = status;
  }
}

function credentialsFromKeys(config: DrupalKeys) {
  return {
    previewer: {
      clientId: config.DRUPAL_PREVIEWER_CLIENT_ID,
      clientSecret: config.DRUPAL_PREVIEWER_CLIENT_SECRET,
    },
    viewer: {
      clientId: config.DRUPAL_VIEWER_CLIENT_ID,
      clientSecret: config.DRUPAL_VIEWER_CLIENT_SECRET,
    },
  };
}

const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z
    .number()
    .finite()
    .nonnegative()
    .default(DEFAULT_TOKEN_LIFETIME_SECONDS),
  token_type: z.string().min(1).default("Bearer"),
});

const errorSchema = z.object({
  error: z.string().optional(),
  error_description: z.string().optional(),
});

export function createDrupalTokenProvider<Mode extends DrupalAccessMode>({
  authUri,
  credentials,
  fetchImplementation = fetchDrupalRead,
  now = Date.now,
}: DrupalTokenProviderOptions<Mode>): (mode: Mode) => Promise<string> {
  const cache = new Map<DrupalAccessMode, TokenCacheEntry>();
  const pending = new Map<DrupalAccessMode, Promise<string>>();

  const requestToken = async (mode: Mode) => {
    const credential = credentials[mode];
    const requestedAt = now();
    const response = await fetchImplementation(authUri, {
      body: new URLSearchParams({
        client_id: credential.clientId,
        client_secret: credential.clientSecret,
        grant_type: "client_credentials",
      }),
      cache: "no-store",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        // Next can replay identical no-store requests across hot reloads.
        "x-token-requested-at": String(requestedAt),
      },
      method: "POST",
    });
    const payload: unknown = await response.json().catch(() => undefined);
    const token = tokenSchema.safeParse(payload);
    if (!response.ok || !token.success) {
      const error = errorSchema.safeParse(payload).data;
      throw new DrupalAuthenticationError(
        error?.error_description ??
          error?.error ??
          "Drupal OAuth did not return an access token",
        response.status
      );
    }

    const {
      access_token: accessToken,
      expires_in: expiresIn,
      token_type: tokenType,
    } = token.data;
    const authorization = `${tokenType} ${accessToken}`;
    cache.set(mode, {
      authorization,
      expiresAt: requestedAt + expiresIn * MILLISECONDS_PER_SECOND,
    });
    return authorization;
  };

  return async (mode: Mode): Promise<string> => {
    const cached = cache.get(mode);
    if (cached && cached.expiresAt - TOKEN_EXPIRY_SKEW_MS > now()) {
      return cached.authorization;
    }

    const inFlight = pending.get(mode);
    if (inFlight) {
      return await inFlight;
    }

    const tokenRequest = requestToken(mode).finally(() => {
      pending.delete(mode);
    });
    pending.set(mode, tokenRequest);
    return await tokenRequest;
  };
}

let runtimeTokenProvider:
  | ReturnType<typeof createDrupalTokenProvider>
  | undefined;

export async function getDrupalAccessToken(
  mode: DrupalAccessMode
): Promise<string> {
  if (!runtimeTokenProvider) {
    const config = keys();
    runtimeTokenProvider = createDrupalTokenProvider({
      authUri: getDrupalAuthUri(config),
      credentials: credentialsFromKeys(config),
    });
  }
  return await runtimeTokenProvider(mode);
}
