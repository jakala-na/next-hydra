import { z } from "zod";

import type { ApplicationEnvironment } from "./config";
import { applicationPath, safeReturnPath } from "./routing";

const sessionKey = "sessionToken";
const sessionScopeKey = "sessionScope";
const transactionPrefix = "ct-admin:oidc:";
const transactionLifetime = 10 * 60 * 1000;

const transactionSchema = z.object({
  applicationId: z.string(),
  createdAt: z.number(),
  projectKey: z.string(),
  returnPath: z.string(),
  scope: z.string(),
});
const callbackClaimsSchema = z.object({ exp: z.number(), nonce: z.string() });

export const buildOidcScope = (
  environment: ApplicationEnvironment,
  projectKey: string
) =>
  [
    "openid",
    `project_key:${projectKey}`,
    ...environment.oAuthScopes.view.map((scope) => `view:${scope}`),
    ...environment.oAuthScopes.manage.map((scope) => `manage:${scope}`),
    ...(environment.additionalOAuthScopes ?? []).flatMap((group) => [
      ...group.view.map((scope) => `view/${group.name}:${scope}`),
      ...group.manage.map((scope) => `manage/${group.name}:${scope}`),
    ]),
    ...(environment.developmentTeam
      ? [
          `team_id:${environment.developmentTeam.teamId}`,
          `application_id:${environment.developmentTeam.applicationId}`,
        ]
      : []),
  ].join(" ");

export const createAuthentication = (
  environment: ApplicationEnvironment,
  storage: Storage,
  now = Date.now
) => {
  const clear = () => {
    if (environment.local) {
      storage.removeItem(sessionKey);
      storage.removeItem(sessionScopeKey);
    }
  };
  return {
    clear,
    complete: (hash: string, projectKey: string) => {
      if (!environment.local) {
        throw new Error(
          "Development sign-in callbacks are unavailable in Merchant Center."
        );
      }
      const params = new URLSearchParams(hash.replace(/^#/u, ""));
      const state = params.get("state");
      const token = params.get("sessionToken");
      if (!state || !token) {
        throw new Error(
          "Merchant Center sign-in did not return a session and state."
        );
      }
      const key = `${transactionPrefix}${state}`;
      const saved = storage.getItem(key);
      storage.removeItem(key);
      if (!saved) {
        throw new Error(
          "This sign-in request has expired or has already been used."
        );
      }
      const transaction = transactionSchema.parse(JSON.parse(saved));
      const [, payload] = token.split(".");
      if (!payload) {
        throw new Error("Merchant Center returned an invalid session.");
      }
      // Only correlates the callback. The gateway verifies the token's signature.
      const claims = callbackClaimsSchema.parse(
        JSON.parse(atob(payload.replaceAll("-", "+").replaceAll("_", "/")))
      );
      if (
        transaction.applicationId !== environment.applicationId ||
        transaction.projectKey !== projectKey ||
        transaction.scope !== buildOidcScope(environment, projectKey) ||
        now() - transaction.createdAt > transactionLifetime ||
        transaction.createdAt > now() ||
        claims.nonce !== state ||
        claims.exp * 1000 <= now()
      ) {
        throw new Error(
          "Merchant Center sign-in could not be correlated to this application."
        );
      }
      storage.setItem(sessionKey, token);
      storage.setItem(sessionScopeKey, transaction.scope);
      return safeReturnPath(
        transaction.returnPath,
        applicationPath(projectKey, environment.entryPointUriPath)
      );
    },
    loginUrl: (projectKey: string, returnPath: string) => {
      const base = applicationPath(projectKey, environment.entryPointUriPath);
      if (!environment.local) {
        const url = new URL("/login", environment.merchantCenterOrigin);
        url.searchParams.set("reason", "unauthorized");
        url.searchParams.set(
          "redirectTo",
          `${environment.merchantCenterOrigin}${safeReturnPath(returnPath, base)}`.replace(
            /^https?:\/\//u,
            ""
          )
        );
        return url.href;
      }
      clear();
      const state = crypto.randomUUID();
      storage.setItem(
        `${transactionPrefix}${state}`,
        JSON.stringify({
          applicationId: environment.applicationId,
          createdAt: now(),
          projectKey,
          returnPath: safeReturnPath(returnPath, base),
          scope: buildOidcScope(environment, projectKey),
        })
      );
      const url = new URL("/login/authorize", environment.merchantCenterOrigin);
      url.search = new URLSearchParams({
        client_id: environment.applicationId ?? "",
        nonce: state,
        reason: "unauthorized",
        response_type: "id_token",
        scope: buildOidcScope(environment, projectKey),
        state,
      }).toString();
      return url.href;
    },
    refresh: (token: string) => {
      if (environment.local) {
        storage.setItem(sessionKey, token);
      }
    },
    token: (projectKey: string) => {
      if (!environment.local) {
        return null;
      }
      if (
        storage.getItem(sessionScopeKey) !==
        buildOidcScope(environment, projectKey)
      ) {
        clear();
        return null;
      }
      return storage.getItem(sessionKey);
    },
  };
};

export type MerchantCenterAuthentication = ReturnType<
  typeof createAuthentication
>;
