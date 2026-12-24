import { CompanyPurchasingPolicyKey } from "@repo/commerce-core/domain/company-purchasing-policy";
import { Effect, Result, Schema } from "effect";
import { HttpClientError } from "effect/http";

import type { RegistrationDetailStatus } from "../components/admin/registration-lifecycle";
import { RegistrationId } from "../domain/identity";
import {
  RegistrationDecisionPublicError,
  RegistrationDecisionOutcomeUnknown,
  PublicRegistrationQueryInvalidCursor,
} from "../public-errors";
import { RegistrationClient, registrationClientLayer } from "./client";
import type { RegistrationHttpApiClient } from "./client";
import {
  RegistrationDecisionRequest,
  ListRegistrationsQuery,
} from "./registration-api";
import type {
  RegistrationDetailResponse,
  ListRegistrationsResponse,
} from "./registration-api";
import { RegistrationHttpResponseError } from "./response-error";

export class RegistrationRequestError extends Error {
  readonly uncertain: boolean;
  constructor(message: string, uncertain = false) {
    super(message);
    this.name = "RegistrationRequestError";
    this.uncertain = uncertain;
  }
}

const unknownDecision = () =>
  new RegistrationRequestError(
    "The decision outcome is unknown. Refresh the registration before taking another action.",
    true
  );
const run = async <A, E>(
  operation: Effect.Effect<A, E>,
  decision = false
): Promise<A> => {
  let result: Result.Result<A, E>;
  try {
    result = await Effect.runPromise(Effect.result(operation));
  } catch {
    throw decision
      ? unknownDecision()
      : new RegistrationRequestError(
          "The registration service is unavailable."
        );
  }
  if (Result.isSuccess(result)) {
    return result.success;
  }
  const error = result.failure;
  if (
    decision &&
    (Schema.is(RegistrationDecisionOutcomeUnknown)(error) ||
      error instanceof RegistrationHttpResponseError ||
      HttpClientError.isHttpClientError(error))
  ) {
    throw unknownDecision();
  }
  const isPublic =
    Schema.is(RegistrationDecisionPublicError)(error) ||
    Schema.is(PublicRegistrationQueryInvalidCursor)(error);
  throw new RegistrationRequestError(
    isPublic ? error.message : "The registration request failed."
  );
};

export interface RegistrationListInput {
  status?: Exclude<RegistrationDetailStatus, "approval_processing">;
  search?: string;
  cursor?: string;
  limit?: number;
}
export interface RegistrationDecisionInput {
  registrationId: string;
  decision: "approved" | "rejected";
  reason?: string;
  purchasingPolicyKey?: string;
}
type DecisionPayload = {
  -readonly [
    K in keyof NonNullable<
      ConstructorParameters<typeof RegistrationDecisionRequest>[0]
    >
  ]: NonNullable<
    ConstructorParameters<typeof RegistrationDecisionRequest>[0]
  >[K];
};

export interface RegistrationBrowserClient {
  readonly list: (
    input: RegistrationListInput
  ) => Promise<ListRegistrationsResponse>;
  readonly get: (id: string) => Promise<RegistrationDetailResponse>;
  readonly decide: (input: RegistrationDecisionInput) => Promise<void>;
}

/** The host supplies transport; both hosts share HttpApi decoders and failure semantics. */
export const makeRegistrationBrowserClient = (
  endpoint: string,
  fetcher: typeof fetch
): RegistrationBrowserClient => {
  const layer = registrationClientLayer(undefined, endpoint, fetcher);
  const request = <A, E>(
    operation: (api: RegistrationHttpApiClient) => Effect.Effect<A, E>
  ) =>
    RegistrationClient.pipe(Effect.flatMap(operation), Effect.provide(layer));
  return {
    decide: async (input) => {
      const registrationId = RegistrationId.make(input.registrationId);
      const payload: DecisionPayload = {};
      if (input.reason) {
        payload.reason = input.reason;
      }
      if (input.decision === "approved" && input.purchasingPolicyKey) {
        payload.purchasingPolicyKey = CompanyPurchasingPolicyKey.make(
          input.purchasingPolicyKey
        );
      }
      const response = await run(
        request((api) => {
          const command = {
            params: { registrationId },
            payload: new RegistrationDecisionRequest(payload),
          };
          return input.decision === "approved"
            ? api.registrations.approve(command)
            : api.registrations.reject(command);
        }),
        true
      );
      if (
        response.registrationId !== registrationId ||
        response.status !== "approval_processing"
      ) {
        throw unknownDecision();
      }
    },
    get: async (id) =>
      await run(
        request((api) =>
          api.registrations.get({
            params: { registrationId: RegistrationId.make(id) },
          })
        )
      ),
    list: async (input) =>
      await run(
        request((api) =>
          api.registrations.list({ query: new ListRegistrationsQuery(input) })
        )
      ),
  };
};
