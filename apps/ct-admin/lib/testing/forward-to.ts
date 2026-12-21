import { buildOidcScope, createAuthentication } from "../authentication";
import { resolveConfiguration } from "../config";
import { merchantCenterForwardFetch } from "../forward-to";

export const environment = resolveConfiguration(
  {
    cloudIdentifier: "gcp-us",
    entryPointUriPath: "admin",
    oAuthScopes: { manage: ["manage_customers"], view: ["view_customers"] },
  },
  "http://localhost:3001"
);
const storage = (selectedEnvironment: typeof environment): Storage => {
  const data = new Map<string, string>([
    ["sessionToken", "test-merchant-session"],
    ["sessionScope", buildOidcScope(selectedEnvironment, "demo-project")],
  ]);
  return {
    clear: () => {
      data.clear();
    },
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
};
export const endpoint = "https://api.example.com";
export const makeAuthentication = (selectedEnvironment = environment) =>
  createAuthentication(selectedEnvironment, storage(selectedEnvironment));
export const makeTransport = (
  fetcher: typeof fetch,
  resource: "registrations" | "impersonation" = "registrations",
  authentication = makeAuthentication()
) =>
  merchantCenterForwardFetch({
    authentication,
    endpoint,
    environment,
    fetcher,
    projectKey: "demo-project",
    resource,
  });
