import type { MerchantCenterAuthentication } from "./authentication";
import type { ApplicationEnvironment } from "./config";

/** A fetch adapter for the shared staff HTTP clients. Commands are never automatically retried. */
export const merchantCenterForwardFetch = ({
  environment,
  authentication,
  projectKey,
  endpoint,
  fetcher = fetch,
  resource = "registrations",
}: {
  readonly environment: ApplicationEnvironment;
  readonly authentication: MerchantCenterAuthentication;
  readonly projectKey: string;
  readonly endpoint: string;
  readonly fetcher?: typeof fetch;
  readonly resource?: "registrations" | "impersonation";
}): typeof fetch => {
  const base = new URL(endpoint);
  if (
    base.protocol !== "https:" ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  ) {
    throw new Error("Configure a public HTTPS API endpoint.");
  }
  const basePath = base.pathname.replace(/\/$/u, "");
  const resourcePath =
    resource === "registrations"
      ? `${basePath}/api/admin/registrations`
      : `${basePath}/impersonation`;
  return async (input, init) => {
    const request = new Request(input, init);
    const target = new URL(request.url);
    if (
      target.origin !== base.origin ||
      !(
        target.pathname === resourcePath ||
        target.pathname.startsWith(`${resourcePath}/`)
      )
    ) {
      throw new Error("The request is outside the configured API resource.");
    }
    const headers = new Headers({
      Accept: "application/json",
      "Accept-version": "v2",
      "Content-Type": "application/json",
      "X-Application-ID": environment.applicationIdentifier ?? "",
      "X-Forward-To": request.url,
      "X-Forward-To-Audience-Policy": "forward-url-origin",
      "X-Forward-To-Claims": "permissions",
      "X-Project-Key": projectKey,
      ...(environment.developmentTeam
        ? { "X-Team-Id": environment.developmentTeam.teamId }
        : {}),
    });
    const token = authentication.token(projectKey);
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    const options: RequestInit = {
      body: request.body === null ? null : await request.text(),
      cache: "no-store",
      credentials: "include",
      headers,
      method: request.method,
      redirect: "error",
      signal: request.signal,
    };
    const response = await fetcher(
      `${environment.mcApiUrl}/proxy/forward-to`,
      options
    );
    const refreshed = response.headers.get("x-refreshed-session-token");
    if (refreshed && response.ok) {
      authentication.refresh(refreshed);
    }
    // A forwarded 401 can come from our API. The native GraphQL client checks
    // Merchant Center session validity and owns clearing an invalid session.
    return response;
  };
};
