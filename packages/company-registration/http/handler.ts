import { AccessTokenVerifier } from "@repo/auth-contract/access-token";
import {
  parseBearerAuthorization,
  readBearerAuthorization,
} from "@repo/auth-contract/http/bearer-token";
import type { CompanyPurchasingPolicyKey } from "@repo/commerce-core/domain/company-purchasing-policy";
import type { CommerceAccounts } from "@repo/commerce-core/services/commerce-accounts";
import { CompanyPurchasingPolicies } from "@repo/commerce-core/services/company-purchasing-policies";
import type { CompanyRegistrationEligibility } from "@repo/commerce-core/services/company-registration-eligibility";
import { CommerceLocale, resolveStore } from "@repo/commerce-core/store";
import { makeSchemaErrorIssues } from "@repo/errors";
import { unexpectedHttpErrorsLayer } from "@repo/errors/http";
import { Cause, Effect, Layer, Option, Redacted } from "effect";
import type { Config } from "effect";
import { HttpRouter, HttpServer, HttpServerRequest } from "effect/http";
import { HttpApiBuilder, HttpApiMiddleware } from "effect/http-api";

import { AuthUserId } from "../domain/identity";
import type { RegistrationId } from "../domain/identity";
import { submitRegistrationForReview } from "../programs/registration-intake";
import type { RegistrationEligibilityProviderError } from "../programs/registration-intake";
import { revokeRegistrationInvitation } from "../programs/registration-onboarding";
import { acceptRegistrationReviewDecision } from "../programs/registration-review";
import type { AcceptRegistrationReviewDecisionInput } from "../programs/registration-review";
import {
  projectRegistrationIntakeValidation,
  registrationBadRequest,
  registrationDecisionOutcomeUnknown,
  registrationSubmissionOutcomeUnknown,
  registrationUnavailable,
  registrationUnauthorized,
} from "../public-errors";
import type { CompanyMemberIdentityProjection } from "../services/company-member-identity-projection";
import {
  IdentityUsers,
  isRecoverableIdentityUserLookupFailure,
} from "../services/identity-users";
import type {
  CompanyMemberInvitations,
  InvitationDeliveries,
  RegistrationInvitations,
} from "../services/invitations";
import type { RegistrationMarketPolicy } from "../services/registration-market-policy";
import type {
  ListRegistrationsInput,
  RegistrationQueryFailure,
} from "../services/registration-queries";
import type { RegistrationReviewAccessError } from "../services/registration-review-access";
import { RegistrationReviewAccess } from "../services/registration-review-access";
import type { RegistrationWorkflow } from "../services/registration-workflow";
import { Registrations } from "../services/registrations";
import type { RegistrationPersistenceFailure } from "../services/registrations";
import type { VatValidator } from "../services/vat-validator";
import {
  CreateRegistrationResponse,
  ListRegistrationsResponse,
  REGISTRATION_DECIDE_PERMISSION,
  REGISTRATION_READ_PERMISSION,
  RegistrationDecisionAccessMiddleware,
  RegistrationDecisionAcceptedResponse,
  RegistrationReviewApi,
  RegistrationSubmissionApi,
  RegistrationInvitationRevokedResponse,
  RegistrationReadAccessMiddleware,
  RegistrationReviewerContext,
  RegistrationSchemaErrorMiddleware,
  toCompanyRegistrationDetails,
  toRegistrationDetailResponse,
  toRegistrationCreateApiError,
  toRegistrationInternalApiError,
  toRegistrationInvitationRevocationApiError,
  toRegistrationQueryApiError,
  toRegistrationReadApiError,
  toRegistrationTransitionApiError,
} from "./registration-api";

type RegistrationRuntimeLayer<E> = Layer.Layer<
  | CompanyRegistrationEligibility
  | CompanyPurchasingPolicies
  | Registrations
  | CommerceAccounts
  | CompanyMemberIdentityProjection
  | IdentityUsers
  | RegistrationMarketPolicy
  | VatValidator
  | RegistrationInvitations
  | CompanyMemberInvitations
  | InvitationDeliveries
  | RegistrationWorkflow,
  E
>;
type RegistrationAuthenticationLayer = Layer.Layer<
  AccessTokenVerifier,
  Config.ConfigError
>;
interface RegistrationReviewDependencies<E, ReviewError> {
  readonly layer: RegistrationRuntimeLayer<E>;
  readonly reviewerAccessLayer: Layer.Layer<
    RegistrationReviewAccess,
    ReviewError
  >;
}

const unauthorized = registrationUnauthorized;

const logRegistrationAuthenticationFailure = (error: {
  readonly _tag: string;
  readonly message: string;
}) =>
  Effect.logError(error.message, error).pipe(
    Effect.annotateLogs({
      operation: "registration.api.authenticate",
      "registration.error.tag": error._tag,
      service: "registration-api",
    })
  );

const isRegistrationEligibilityProviderError = (error: {
  readonly _tag: string;
}): error is RegistrationEligibilityProviderError =>
  error._tag === "CommerceAccountUnavailable" ||
  error._tag === "IdentityUserLookupFailure" ||
  error._tag === "RegistrationQueryFailure";

type ClassifiedRegistrationInfrastructureFailure =
  | RegistrationQueryFailure
  | RegistrationPersistenceFailure;

const retainRecoverableRegistrationInfrastructureFailure = <
  Failure extends ClassifiedRegistrationInfrastructureFailure,
>(
  error: Failure
): Effect.Effect<never, Failure> =>
  Effect.logError(error.message, error.cause).pipe(
    Effect.annotateLogs({
      "registration.error.tag": error._tag,
      "registration.failure.reason": error.reason,
    }),
    Effect.andThen(
      error.reason === "unavailable" ? Effect.fail(error) : Effect.die(error)
    )
  );

const authorizeRegistrationReview = <A>(
  credential: Redacted.Redacted,
  authorize: (token: string) => Effect.Effect<A, RegistrationReviewAccessError>
) =>
  Effect.gen(function* authorizeRegistrationReviewEffect() {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const authorization = parseBearerAuthorization(
      request.headers.authorization,
      credential
    );
    if (authorization._tag !== "Token") {
      return yield* Effect.fail(unauthorized());
    }
    return yield* authorize(authorization.token);
  });

const registrationReadAccessMiddlewareLayer = Layer.effect(
  RegistrationReadAccessMiddleware,
  Effect.gen(function* registrationReadAccessMiddlewareLayer() {
    const access = yield* RegistrationReviewAccess;
    return {
      accessToken: (httpEffect, { credential }) =>
        authorizeRegistrationReview(credential, (token) =>
          access.check(token, REGISTRATION_READ_PERMISSION)
        ).pipe(Effect.andThen(httpEffect)),
    };
  })
);

const registrationDecisionAccessMiddlewareLayer = Layer.effect(
  RegistrationDecisionAccessMiddleware,
  Effect.gen(function* registrationDecisionAccessMiddlewareLayer() {
    const access = yield* RegistrationReviewAccess;
    return {
      accessToken: (httpEffect, { credential }) =>
        authorizeRegistrationReview(credential, (token) =>
          access.authorize(token, REGISTRATION_DECIDE_PERMISSION)
        ).pipe(
          Effect.flatMap((reviewer) =>
            Effect.provideService(
              httpEffect,
              RegistrationReviewerContext,
              reviewer
            )
          )
        ),
    };
  })
);

const registrationSchemaErrorMiddlewareLayer =
  HttpApiMiddleware.layerSchemaErrorTransform(
    RegistrationSchemaErrorMiddleware,
    (error) =>
      error.kind === "Body"
        ? Effect.die(error)
        : Effect.fail(
            registrationBadRequest(
              "The registration request is invalid.",
              makeSchemaErrorIssues(
                error.cause,
                "The registration request is invalid."
              )
            )
          )
  );

const makeSubmissionHandlers = () =>
  HttpApiBuilder.group(
    RegistrationSubmissionApi,
    "registrationSubmission",
    Effect.fn(function* buildSubmissionHandlers(handlers) {
      const accessTokenVerifier = yield* AccessTokenVerifier;
      const identityUsers = yield* IdentityUsers;

      const submittedByAuthUserId = Effect.fn(
        "RegistrationHttp.submittedByAuthUserId"
      )(function* submittedByAuthUserId(
        details: ReturnType<typeof toCompanyRegistrationDetails>
      ) {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const authorization = readBearerAuthorization(
          request.headers.authorization
        );
        if (authorization._tag !== "Token") {
          return;
        }

        const verified = yield* accessTokenVerifier
          .verify(authorization.token)
          .pipe(
            Effect.map(Option.some),
            Effect.catchTag("AccessTokenInvalid", () =>
              Effect.succeed(Option.none())
            )
          );
        if (Option.isNone(verified)) {
          return;
        }

        const identity = yield* identityUsers.getById(
          AuthUserId.make(verified.value.authUserId)
        );
        return Redacted.value(identity.email).trim().toLowerCase() ===
          Redacted.value(details.email).trim().toLowerCase()
          ? identity.authUserId
          : undefined;
      });

      return handlers.handle("create", ({ headers, payload }) =>
        Effect.gen(function* createRegistration() {
          const details = toCompanyRegistrationDetails(payload);
          const submittedBy = yield* submittedByAuthUserId(details).pipe(
            Effect.catchTag("IdentityUserNotFound", () => Effect.void)
          );
          const { storeKey } = resolveStore({
            locale: CommerceLocale.make(headers["x-context-locale"]),
          });
          const registration = yield* submitRegistrationForReview(
            submittedBy === undefined
              ? { details, storeKey }
              : { details, storeKey, submittedByAuthUserId: submittedBy }
          ).pipe(Effect.withSpan("registration.api.create.submit"));
          yield* Effect.annotateCurrentSpan({
            "registration.id": String(registration.id),
          });

          return new CreateRegistrationResponse({
            registrationId: registration.id,
            status: "awaiting_approval",
            storeKey: registration.storeKey,
          });
        }).pipe(
          // oxlint-disable-next-line promise/prefer-await-to-callbacks -- This is an Effect error-channel handler, not Promise control flow.
          Effect.catchTags({
            AccessTokenVerificationFailure: (error) =>
              logRegistrationAuthenticationFailure(error).pipe(
                Effect.andThen(
                  error.reason === "unavailable"
                    ? Effect.fail(
                        registrationUnavailable(headers["x-context-locale"])
                      )
                    : Effect.die(error)
                )
              ),
            IdentityUserLookupFailure: (error) =>
              isRecoverableIdentityUserLookupFailure(error)
                ? Effect.fail(error)
                : Effect.die(error),
            RegistrationPersistenceFailure:
              retainRecoverableRegistrationInfrastructureFailure,
            RegistrationQueryFailure:
              retainRecoverableRegistrationInfrastructureFailure,
          }),
          Effect.tapCause((cause) =>
            cause.reasons.some(
              (reason) =>
                Cause.isDieReason(reason) ||
                (Cause.isFailReason(reason) &&
                  (reason.error._tag === "RegistrationPersistenceFailure" ||
                    isRegistrationEligibilityProviderError(reason.error)))
            )
              ? Effect.logError("Failed to create registration", cause)
              : Effect.void
          ),
          Effect.annotateLogs({
            operation: "registration.api.create",
            service: "registration-api",
          }),
          Effect.annotateSpans({
            "registration.operation": "create",
          }),
          Effect.withSpan("registration.api.create"),
          Effect.withLogSpan("registration.api.create"),
          Effect.mapError((error) => {
            switch (error._tag) {
              case "RegistrationApiError": {
                return error;
              }
              case "RegistrationIntakeValidationError": {
                return projectRegistrationIntakeValidation(
                  error,
                  headers["x-context-locale"]
                );
              }
              case "RegistrationPersistenceFailure": {
                return toRegistrationCreateApiError(error);
              }
              case "CommerceAccountUnavailable":
              case "IdentityUserLookupFailure":
              case "RegistrationQueryFailure": {
                return toRegistrationInternalApiError();
              }
              case "RegistrationWorkflowStartUnavailable": {
                return registrationUnavailable(headers["x-context-locale"]);
              }
              case "RegistrationWorkflowStartOutcomeUnknown": {
                return registrationSubmissionOutcomeUnknown(
                  headers["x-context-locale"]
                );
              }
              default: {
                return error satisfies never;
              }
            }
          })
        )
      );
    })
  );

const makeReviewHandlers = () =>
  HttpApiBuilder.group(
    RegistrationReviewApi,
    "registrations",
    Effect.fn(function* buildReviewHandlers(handlers) {
      const registrations = yield* Registrations;
      const acceptDecision = (input: {
        readonly purchasingPolicyKey?: CompanyPurchasingPolicyKey;
        readonly decision: "approved" | "rejected";
        readonly reason?: string;
        readonly registrationId: RegistrationId;
      }) =>
        Effect.gen(function* acceptRegistrationDecision() {
          const reviewer = yield* RegistrationReviewerContext;
          const decision: AcceptRegistrationReviewDecisionInput = {
            decision: input.decision,
            registrationId: input.registrationId,
            reviewer,
          };
          if (input.reason !== undefined) {
            Object.assign(decision, { reason: input.reason });
          }
          if (input.purchasingPolicyKey !== undefined) {
            Object.assign(decision, {
              purchasingPolicyKey: input.purchasingPolicyKey,
            });
          }
          yield* acceptRegistrationReviewDecision(decision);

          return new RegistrationDecisionAcceptedResponse({
            registrationId: input.registrationId,
            status: "approval_processing",
          });
        }).pipe(
          Effect.catchTag(
            "RegistrationPersistenceFailure",
            retainRecoverableRegistrationInfrastructureFailure
          ),
          Effect.tapCause((cause) =>
            Effect.logError("Failed to accept registration decision", cause)
          ),
          Effect.annotateLogs({
            operation: "registration.api.decision.accept",
            "registration.decision": input.decision,
            "registration.id": String(input.registrationId),
            service: "registration-api",
          }),
          Effect.annotateSpans({
            "registration.decision": input.decision,
            "registration.id": String(input.registrationId),
            "registration.operation": "decision.accept",
          }),
          Effect.withSpan("registration.api.decision.accept"),
          Effect.withLogSpan("registration.api.decision.accept"),
          Effect.mapError((error) => {
            if (error._tag === "RegistrationWorkflowResumeOutcomeUnknown") {
              return registrationDecisionOutcomeUnknown(error.registrationId);
            }
            if (error._tag === "CommerceAccountUnavailable") {
              return registrationUnavailable();
            }

            return toRegistrationTransitionApiError(error);
          })
        );

      return handlers
        .handle("list", ({ query }) => {
          const input: ListRegistrationsInput = {};
          if (query.status !== undefined) {
            Object.assign(input, { status: query.status });
          }
          if (query.search !== undefined) {
            Object.assign(input, { search: query.search });
          }
          if (query.cursor !== undefined) {
            Object.assign(input, { cursor: query.cursor });
          }
          if (query.limit !== undefined) {
            Object.assign(input, { limit: query.limit });
          }

          return registrations.list(input).pipe(
            Effect.map((result) => {
              const items = result.items.map((item) =>
                toRegistrationDetailResponse(item.registration)
              );

              return new ListRegistrationsResponse(
                result.nextCursor
                  ? { items, nextCursor: result.nextCursor }
                  : { items }
              );
            }),
            Effect.tapErrorTag("RegistrationQueryFailure", (error) =>
              Effect.logError(error.message)
            ),
            Effect.catchTag(
              "RegistrationQueryFailure",
              retainRecoverableRegistrationInfrastructureFailure
            ),
            Effect.annotateLogs({
              operation: "registration.api.list",
              service: "registration-api",
            }),
            Effect.mapError(toRegistrationQueryApiError)
          );
        })
        .handle("get", ({ params }) =>
          registrations.get(params.registrationId).pipe(
            Effect.catchTag(
              "RegistrationPersistenceFailure",
              retainRecoverableRegistrationInfrastructureFailure
            ),
            Effect.mapError(toRegistrationReadApiError),
            Effect.flatMap((registration) =>
              CompanyPurchasingPolicies.pipe(
                Effect.flatMap((policies) =>
                  policies.list(registration.storeKey)
                ),
                Effect.map((policies) =>
                  toRegistrationDetailResponse(registration, policies)
                ),
                Effect.mapError(() => registrationUnavailable())
              )
            )
          )
        )
        .handle("approve", ({ params, payload }) => {
          const decision: Parameters<typeof acceptDecision>[0] = {
            decision: "approved",
            registrationId: params.registrationId,
          };
          if (payload.reason !== undefined) {
            Object.assign(decision, { reason: payload.reason });
          }
          if (payload.purchasingPolicyKey !== undefined) {
            Object.assign(decision, {
              purchasingPolicyKey: payload.purchasingPolicyKey,
            });
          }
          return acceptDecision(decision);
        })
        .handle("reject", ({ params, payload }) => {
          const decision: Parameters<typeof acceptDecision>[0] = {
            decision: "rejected",
            registrationId: params.registrationId,
          };
          if (payload.reason !== undefined) {
            Object.assign(decision, { reason: payload.reason });
          }
          if (payload.purchasingPolicyKey !== undefined) {
            Object.assign(decision, {
              purchasingPolicyKey: payload.purchasingPolicyKey,
            });
          }
          return acceptDecision(decision);
        })
        .handle("revokeInvitation", ({ params }) =>
          Effect.gen(function* revokeInvitation() {
            const reviewer = yield* RegistrationReviewerContext;
            yield* revokeRegistrationInvitation({
              actor: reviewer,
              registrationId: params.registrationId,
            });

            return new RegistrationInvitationRevokedResponse({
              onboardingStatus: "revoked",
              registrationId: params.registrationId,
            });
          }).pipe(
            Effect.catchTag(
              "RegistrationPersistenceFailure",
              retainRecoverableRegistrationInfrastructureFailure
            ),
            Effect.tapCause((cause) =>
              Effect.logError("Failed to revoke registration invitation", cause)
            ),
            Effect.annotateLogs({
              operation: "registration.api.invitation.revoke",
              "registration.id": String(params.registrationId),
              service: "registration-api",
            }),
            Effect.withSpan("registration.api.invitation.revoke"),
            Effect.withLogSpan("registration.api.invitation.revoke"),
            Effect.mapError(toRegistrationInvitationRevocationApiError)
          )
        );
    })
  );

export const makeRegistrationSubmissionLayer = <E>(dependencies: {
  readonly customerAuthenticationLayer: RegistrationAuthenticationLayer;
  readonly layer: RegistrationRuntimeLayer<E>;
}) =>
  HttpApiBuilder.layer(RegistrationSubmissionApi).pipe(
    Layer.provide(
      makeSubmissionHandlers().pipe(
        Layer.provide(dependencies.customerAuthenticationLayer)
      )
    ),
    Layer.provide(registrationSchemaErrorMiddlewareLayer),
    Layer.provide(unexpectedHttpErrorsLayer),
    Layer.provide(dependencies.layer),
    HttpRouter.provideRequest(dependencies.layer),
    Layer.provide(HttpServer.layerServices)
  );

export const makeRegistrationReviewLayer = <E, ReviewError>(
  dependencies: RegistrationReviewDependencies<E, ReviewError>
) => {
  const { reviewerAccessLayer } = dependencies;
  const registrationReadAccessLayer =
    registrationReadAccessMiddlewareLayer.pipe(
      Layer.provide(reviewerAccessLayer)
    );
  const registrationDecisionAccessLayer =
    registrationDecisionAccessMiddlewareLayer.pipe(
      Layer.provide(reviewerAccessLayer)
    );
  return HttpApiBuilder.layer(RegistrationReviewApi).pipe(
    Layer.provide(makeReviewHandlers()),
    Layer.provide(registrationSchemaErrorMiddlewareLayer),
    Layer.provide(registrationReadAccessLayer),
    Layer.provide(registrationDecisionAccessLayer),
    Layer.provide(unexpectedHttpErrorsLayer),
    Layer.provide(dependencies.layer),
    HttpRouter.provideRequest(dependencies.layer),
    Layer.provide(HttpServer.layerServices)
  );
};
