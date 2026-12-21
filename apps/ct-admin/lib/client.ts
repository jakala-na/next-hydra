import type { TypedDocumentNode } from "@graphql-typed-document-node/core";
import { getOperationAST, OperationTypeNode, print } from "graphql";
import { z } from "zod";

import type { MerchantCenterAuthentication } from "./authentication";
import type { ApplicationEnvironment } from "./config";

export class MerchantCenterRequestError extends Error {
  readonly status: number;
  readonly correlationId: string | null | undefined;
  constructor(message: string, status: number, correlationId?: string | null) {
    super(message);
    this.name = "MerchantCenterRequestError";
    this.status = status;
    this.correlationId = correlationId;
  }
}

const responseSchema = z.object({
  data: z.record(z.unknown()).nullish(),
  errors: z.array(z.object({ message: z.string() })).optional(),
});

export const createMerchantCenterClient = ({
  environment,
  authentication,
  projectKey,
  fetcher = fetch,
}: {
  readonly environment: ApplicationEnvironment;
  readonly authentication: MerchantCenterAuthentication;
  readonly projectKey: string;
  readonly fetcher?: typeof fetch;
}) => ({
  query: async <Result, Variables extends object>(
    document: TypedDocumentNode<Result, Variables>,
    variables: Variables,
    options: {
      readonly target: "mc" | "ctp";
      readonly signal?: AbortSignal | undefined;
    }
  ): Promise<Result> => {
    if (getOperationAST(document)?.operation !== OperationTypeNode.QUERY) {
      throw new Error("This client currently supports GraphQL queries only.");
    }
    const send = async (renew: boolean) => {
      const headers = new Headers({
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Application-ID": environment.applicationIdentifier ?? "",
        "X-Correlation-ID": `mc/${projectKey}/unknown/${crypto.randomUUID()}`,
        "X-Graphql-Target": options.target,
        "X-Project-Key": projectKey,
        "X-User-Agent": "ct-admin/0.1.0",
        ...(environment.developmentTeam
          ? { "X-Team-Id": environment.developmentTeam.teamId }
          : {}),
      });
      const token = authentication.token(projectKey);
      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }
      if (renew) {
        headers.set("X-Force-Token", "true");
      }
      const response = await fetcher(`${environment.mcApiUrl}/graphql`, {
        body: JSON.stringify({ query: print(document), variables }),
        cache: "no-store",
        credentials: "include",
        headers,
        method: "POST",
        signal: options.signal,
      });
      if (response.ok) {
        const refreshed = response.headers.get("x-refreshed-session-token");
        if (refreshed) {
          authentication.refresh(refreshed);
        }
      }
      return response;
    };
    let response = await send(false);
    if (response.status === 401) {
      response = await send(true);
    }
    const correlationId = response.headers.get("x-correlation-id");
    if (!response.ok) {
      if (response.status === 401) {
        authentication.clear();
      }
      const message =
        new Map([
          [401, "Sign in to Merchant Center to continue."],
          [
            403,
            "Your Merchant Center account cannot access this application or project.",
          ],
        ]).get(response.status) ?? "The Merchant Center request failed.";
      throw new MerchantCenterRequestError(
        message,
        response.status,
        correlationId
      );
    }
    const body = responseSchema.parse(await response.json());
    const errors = body.errors ?? [];
    if (errors.length > 0 || !body.data) {
      throw new MerchantCenterRequestError(
        errors.length > 0
          ? `Merchant Center GraphQL error: ${errors.map(({ message }) => message).join("; ")}`
          : "Merchant Center returned an invalid response.",
        response.status,
        correlationId
      );
    }
    // SAFETY: the envelope is parsed, GraphQL validates the operation, and the
    // gql.tada document supplies its result shape at this transport seam.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- This is the typed GraphQL transport boundary.
    return body.data as Result;
  },
});

export type MerchantCenterClient = ReturnType<
  typeof createMerchantCenterClient
>;
