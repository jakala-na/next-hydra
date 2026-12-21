import { randomUUID } from "node:crypto";

import {
  AccessTokenInvalid,
  AccessTokenVerificationFailure,
  AccessTokenVerifier,
  AuthUserId as AccessTokenAuthUserId,
  VerifiedAccessToken,
  authPermissionsFrom,
} from "@repo/auth/access-token";
import { CommerceCustomerId } from "@repo/commerce-core/domain/commerce-account";
import { CompanyPurchasingPolicy } from "@repo/commerce-core/domain/company-purchasing-policy";
import {
  CommerceAccountUnavailable,
  CommerceAccounts,
  CommerceCustomerIdNotFound,
} from "@repo/commerce-core/services/commerce-accounts";
import { CompanyPurchasingPolicies } from "@repo/commerce-core/services/company-purchasing-policies";
import { CompanyRegistrationEligibility } from "@repo/commerce-core/services/company-registration-eligibility";
import { StoreKey, storeConfiguration } from "@repo/commerce-core/store";
import { organizationRegistrationReviewAccessLayer } from "@repo/company-registration/admin/review-access";
import { RegistrationReviewerActor } from "@repo/company-registration/domain/actors";
import { ApprovedDecision } from "@repo/company-registration/domain/approval";
import {
  AuthUserId,
  CountryCode,
  Email,
  InvitationId,
  RegistrationId,
} from "@repo/company-registration/domain/identity";
import type { IdentityUserProfile } from "@repo/company-registration/domain/identity";
import { RevokedInvitation } from "@repo/company-registration/domain/invitations";
import {
  ApprovalProcessingRegistration,
  ApprovedRegistration,
  AwaitingApprovalRegistration,
} from "@repo/company-registration/domain/registration";
import type { Registration } from "@repo/company-registration/domain/registration";
import {
  CreateRegistrationResponse,
  CreateRegistrationRequest,
  toCompanyRegistrationDetails,
} from "@repo/company-registration/http/registration-api";
import { CompanyMemberIdentityProjection } from "@repo/company-registration/services/company-member-identity-projection";
import {
  IdentityUserLookupFailure,
  IdentityUserNotFound,
  IdentityUsers,
} from "@repo/company-registration/services/identity-users";
import {
  InvitationConflict,
  InvitationExpired,
  InvitationNotFound,
  invitationCapabilitiesLayerMemory,
  RegistrationInvitations,
} from "@repo/company-registration/services/invitations";
import { RegistrationMarketPolicy } from "@repo/company-registration/services/registration-market-policy";
import {
  listRegistrationRecords,
  RegistrationQueryFailure,
} from "@repo/company-registration/services/registration-queries";
import { RegistrationReviewAccess } from "@repo/company-registration/services/registration-review-access";
import {
  RegistrationWorkflow,
  RegistrationWorkflowInvitationResumeOutcomeUnknown,
  RegistrationWorkflowResumeOutcomeUnknown,
  RegistrationWorkflowStartUnavailable,
} from "@repo/company-registration/services/registration-workflow";
import {
  RegistrationNotFound,
  RegistrationOnboardingTransitionConflict,
  Registrations,
  RegistrationTransitionConflict,
} from "@repo/company-registration/services/registrations";
import { VatValidator } from "@repo/company-registration/services/vat-validator";
import {
  Context,
  DateTime,
  Effect,
  Layer,
  Option,
  Redacted,
  Schema,
} from "effect";
import { beforeEach, describe, expect, test, vi } from "vitest";

const HTTP_OK = 200;
const HTTP_CREATED = 201;
const HTTP_BAD_REQUEST = 400;
const HTTP_FORBIDDEN = 403;
const HTTP_CONFLICT = 409;
const HTTP_INTERNAL_SERVER_ERROR = 500;
const HTTP_NOT_FOUND = 404;
const HTTP_SERVICE_UNAVAILABLE = 503;
const HTTP_UNAUTHORIZED = 401;
const HTTP_UNPROCESSABLE_ENTITY = 422;

const workflowMocks = vi.hoisted(() => ({
  resumeInvitation:
    vi.fn<(invitationId: string, event: unknown) => Promise<void>>(),
  resumeReview:
    vi.fn<(registrationId: string, decision: unknown) => Promise<void>>(),
  start: vi.fn<(registrationId: string) => Promise<{ readonly id: string }>>(),
}));

const registrationPayload = {
  address: {
    additionalStreetInfo: "Suite 42",
    city: "New York",
    country: "US",
    postalCode: "10001",
    region: "NY",
    streetName: "1 Computation Way",
  },
  companyName: "Hydra Supplies",
  companyPhone: "+1 555 0100",
  contactFirstName: "Ada",
  contactLastName: "Lovelace",
  email: "ada@example.com",
  vatId: "VAT-123",
};

const reviewerPayload = {
  reason: "Looks good",
};

const reviewerWorkflowPayload = {
  authUserId: "auth-reviewer-1",
  email: "reviewer@example.com",
  name: "Registration Reviewer",
};

const request = (
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>
) =>
  new Request(`http://api.test${path}`, {
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      authorization: "Bearer admin-token",
      "x-context-locale": "en-US",
      ...headers,
    },
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const makeAwaitingRegistration = (
  registrationId: string,
  payload: typeof registrationPayload = registrationPayload
) =>
  new AwaitingApprovalRegistration({
    _tag: "AwaitingApprovalRegistration",
    createdAt: DateTime.toDateUtc(
      DateTime.makeUnsafe("2026-03-22T00:00:00.000Z")
    ),
    details: toCompanyRegistrationDetails(
      new CreateRegistrationRequest(payload)
    ),
    id: RegistrationId.make(registrationId),
    status: "awaiting_approval",
    storeKey: StoreKey.make("default-store"),
    updatedAt: DateTime.toDateUtc(
      DateTime.makeUnsafe("2026-03-22T00:00:00.000Z")
    ),
  });

const makeApprovedRegistration = (
  registrationId: string,
  payload: typeof registrationPayload = registrationPayload
) => {
  const awaiting = makeAwaitingRegistration(registrationId, payload);

  return new ApprovedRegistration({
    _tag: "ApprovedRegistration",
    createdAt: awaiting.createdAt,
    decision: new ApprovedDecision({
      actor: new RegistrationReviewerActor({
        actorType: "registration_reviewer",
        authUserId: AuthUserId.make("auth-reviewer-1"),
        email: Redacted.make(Email.make("reviewer@example.com"), {
          label: "email",
        }),
        name: "Registration Reviewer",
      }),
      decidedAt: DateTime.toDateUtc(
        DateTime.makeUnsafe("2026-03-22T00:00:01.000Z")
      ),
      decision: "approved",
    }),
    details: awaiting.details,
    id: awaiting.id,
    invitationId: InvitationId.make("invitation-1"),
    onboarding: { status: "invited" },
    status: "approved",
    storeKey: awaiting.storeKey,
    updatedAt: DateTime.toDateUtc(
      DateTime.makeUnsafe("2026-03-22T00:00:01.000Z")
    ),
  });
};

const requiredInvitationId = (registration: ApprovedRegistration) => {
  if (registration.invitationId === undefined) {
    throw new Error("Expected registration invitation id");
  }
  return registration.invitationId;
};

const makeApiLayer = (
  seed: readonly Registration[] = [],
  options: {
    readonly hasCustomerWithEmail?: boolean;
    readonly hasCustomerWithEmailFailure?: CommerceAccountUnavailable;
    readonly hasCustomerForAuthUserId?: boolean;
    readonly hasIdentityUserWithEmail?: boolean;
    readonly hasIdentityUserWithEmailFailure?: IdentityUserLookupFailure;
    readonly identityUserEmail?: string;
    readonly identityUserGetFailure?:
      | IdentityUserLookupFailure
      | IdentityUserNotFound;
    readonly invalidVatIds?: readonly string[];
    readonly invitationRevokeFailure?:
      | InvitationConflict
      | InvitationExpired
      | InvitationNotFound;
    readonly listFailure?: RegistrationQueryFailure;
    readonly purchasingPolicies?: readonly CompanyPurchasingPolicy[];
    readonly supportedRegistrationCountries?: readonly string[];
  } = {}
) => {
  const registrations = new Map<string, Registration>(
    seed.map((registration) => [String(registration.id), registration])
  );
  const list = vi.fn<Registrations["Service"]["list"]>((input) =>
    options.listFailure === undefined
      ? listRegistrationRecords(
          [...registrations.values()].map((registration) => ({
            createdAt: registration.createdAt,
            id: String(registration.id),
            lastModifiedAt: registration.updatedAt,
            registration,
          })),
          input
        )
      : Effect.fail(options.listFailure)
  );
  const get = vi.fn<Registrations["Service"]["get"]>((registrationId) => {
    const registration = registrations.get(String(registrationId));

    return registration
      ? Effect.succeed(registration)
      : Effect.fail(
          new RegistrationNotFound({
            message: `Registration ${registrationId} was not found`,
            registrationId,
          })
        );
  });

  const registrationOperations: Omit<
    typeof Registrations.Service,
    "list" | "hasBlockingEmail" | "findByInvitationId"
  > = {
    createAwaitingApproval: ({ details, storeKey, submittedByAuthUserId }) =>
      Effect.sync(() => {
        const registrationId = RegistrationId.make(randomUUID());
        const createdAt = DateTime.toDateUtc(
          DateTime.makeUnsafe("2026-03-22T00:00:00.000Z")
        );
        const registrationFields = {
          _tag: "AwaitingApprovalRegistration",
          createdAt,
          details,
          id: registrationId,
          status: "awaiting_approval",
          storeKey,
          updatedAt: createdAt,
        } as const;
        const registration = new AwaitingApprovalRegistration(
          submittedByAuthUserId === undefined
            ? registrationFields
            : { ...registrationFields, submittedByAuthUserId }
        );

        registrations.set(String(registrationId), registration);
        return registration;
      }),
    discardAwaitingApproval: (registrationId) =>
      Effect.sync(() => {
        registrations.delete(String(registrationId));
      }),
    get,
    markApprovalProcessing: ({ registrationId, decision }) =>
      Effect.gen(function* markApprovalProcessing() {
        const current = registrations.get(String(registrationId));

        if (!current) {
          return yield* new RegistrationNotFound({
            message: `Registration ${registrationId} was not found`,
            registrationId,
          });
        }

        if (current._tag !== "AwaitingApprovalRegistration") {
          if (current.decision.decision === decision.decision) {
            return current;
          }

          return yield* new RegistrationTransitionConflict({
            attemptedDecision: decision.decision,
            currentState: current._tag,
            message: `Cannot mark registration ${registrationId} as ${decision.decision} from ${current._tag}`,
            registrationId,
          });
        }

        const processing = new ApprovalProcessingRegistration({
          _tag: "ApprovalProcessingRegistration",
          createdAt: current.createdAt,
          decision,
          details: current.details,
          id: current.id,
          status: "approval_processing",
          storeKey: current.storeKey,
          updatedAt: DateTime.toDateUtc(
            DateTime.makeUnsafe("2026-03-22T00:00:01.000Z")
          ),
        });

        registrations.set(String(registrationId), processing);
        return processing;
      }),
    markApproved: () => Effect.die("not used"),
    markOnboardingStatus: (transition) =>
      Effect.gen(function* () {
        const current = registrations.get(String(transition.registrationId));
        if (current?._tag !== "ApprovedRegistration") {
          return yield* Effect.die(new Error("Registration is not approved"));
        }

        if (current.onboardingStatus === transition.status) {
          return current;
        }

        if (current.onboardingStatus !== "invited") {
          return yield* new RegistrationOnboardingTransitionConflict({
            attemptedStatus: transition.status,
            currentState: current.onboardingStatus,
            message: `Cannot mark registration ${transition.registrationId} onboarding as ${transition.status} from ${current.onboardingStatus}`,
            registrationId: transition.registrationId,
          });
        }

        const updated = new ApprovedRegistration({
          _tag: "ApprovedRegistration",
          createdAt: current.createdAt,
          decision: current.decision,
          details: current.details,
          id: current.id,
          invitationId: current.invitationId,
          onboarding:
            transition.status === "accepted"
              ? {
                  acceptedAuthUserId: transition.acceptedAuthUserId,
                  status: "accepted",
                }
              : { status: transition.status },
          status: "approved",
          storeKey: current.storeKey,
          updatedAt: DateTime.toDateUtc(
            DateTime.makeUnsafe("2026-03-22T00:00:02.000Z")
          ),
        });
        registrations.set(String(transition.registrationId), updated);
        return updated;
      }),
    markRejected: () => Effect.die("not used"),
  };

  const queriesLayer = Layer.succeed(Registrations, {
    ...registrationOperations,
    findByInvitationId: () => Effect.die("not used"),
    hasBlockingEmail: (email) =>
      listRegistrationRecords(
        [...registrations.values()].map((registration) => ({
          createdAt: registration.createdAt,
          id: String(registration.id),
          lastModifiedAt: registration.updatedAt,
          registration,
        })),
        {}
      ).pipe(
        Effect.map((result) =>
          result.items.some(
            (item) =>
              (item.registration.status === "awaiting_approval" ||
                item.registration.status === "approval_processing") &&
              String(Redacted.value(item.registration.details.email))
                .trim()
                .toLowerCase() ===
                String(Redacted.value(email)).trim().toLowerCase()
          )
        )
      ),
    list,
  });
  const rawCommerceAccountsLayer = Layer.succeed(
    CommerceAccounts,
    CommerceAccounts.of({
      addAssociate: () => Effect.die("not used"),
      createFromRegistration: () => Effect.die("not used"),
      getCustomerIdByAuthUserId: (authUserId) =>
        options.hasCustomerForAuthUserId === true
          ? Effect.succeed(CommerceCustomerId.make(`customer-${authUserId}`))
          : Effect.fail(
              new CommerceCustomerIdNotFound({
                authUserId,
                message: "Commerce customer does not exist for auth user",
              })
            ),
      getCustomerProfile: () => Effect.die("not used"),
      hasCustomerWithEmail: () =>
        options.hasCustomerWithEmailFailure
          ? Effect.fail(options.hasCustomerWithEmailFailure)
          : Effect.succeed(options.hasCustomerWithEmail ?? false),
      linkRegistrantIdentity: () => Effect.die("not used"),
      listBusinessUnitMembershipsForCustomerInStore: () =>
        Effect.die("not used"),
    })
  );
  const commerceAccountsLayer =
    CompanyRegistrationEligibility.layerFromAccounts.pipe(
      Layer.provideMerge(rawCommerceAccountsLayer)
    );
  const identityUsersLayer = Layer.succeed(
    IdentityUsers,
    IdentityUsers.of({
      findByEmail: () => Effect.succeed(Option.none()),
      getById: (authUserId) =>
        options.identityUserGetFailure === undefined
          ? Effect.succeed({
              authUserId,
              email: Redacted.make(
                Email.make(options.identityUserEmail ?? "reviewer@example.com"),
                {
                  label: "email",
                }
              ),
              name: "Registration Reviewer",
            } satisfies IdentityUserProfile)
          : Effect.fail(options.identityUserGetFailure),
      hasUserWithEmail: () =>
        options.hasIdentityUserWithEmailFailure === undefined
          ? Effect.succeed(options.hasIdentityUserWithEmail ?? false)
          : Effect.fail(options.hasIdentityUserWithEmailFailure),
    })
  );
  const vatValidatorLayer = VatValidator.layerMemoryFrom({
    invalidVatIds: options.invalidVatIds ?? [],
  });
  const registrationMarketPolicyLayer =
    RegistrationMarketPolicy.layerMemoryFrom({
      supportedCountries: (
        options.supportedRegistrationCountries ?? [
          registrationPayload.address.country,
        ]
      ).map((country) => CountryCode.make(country)),
    });
  const registrationInvitationsLayer = Layer.succeed(
    RegistrationInvitations,
    RegistrationInvitations.of({
      accept: () => Effect.die("not used"),
      issue: () => Effect.die("not used"),
      revoke: (input) =>
        options.invitationRevokeFailure
          ? Effect.fail(options.invitationRevokeFailure)
          : Effect.succeed(
              new RevokedInvitation({
                _tag: "RevokedInvitation",
                createdAt: DateTime.toDateUtc(
                  DateTime.makeUnsafe("2026-03-22T00:00:01.000Z")
                ),
                expiresAt: DateTime.toDateUtc(
                  DateTime.makeUnsafe("2026-04-21T00:00:01.000Z")
                ),
                id: input.invitationId,
                intent: input.intent,
                issuedBy: input.issuedBy,
                revokedAt: DateTime.toDateUtc(
                  DateTime.makeUnsafe("2026-03-22T00:00:02.000Z")
                ),
                revokedBy: input.revokedBy,
              })
            ),
    })
  );
  return {
    get,
    layer: Layer.mergeAll(
      Layer.succeed(CompanyPurchasingPolicies, {
        assign: () => Effect.die("not used"),
        list: () => Effect.succeed(options.purchasingPolicies ?? []),
      }),
      queriesLayer,
      commerceAccountsLayer,
      identityUsersLayer,
      registrationMarketPolicyLayer,
      vatValidatorLayer,
      invitationCapabilitiesLayerMemory,
      registrationInvitationsLayer,
      Layer.succeed(
        CompanyMemberIdentityProjection,
        CompanyMemberIdentityProjection.of({
          projectAcceptedInvitation: () => Effect.void,
          projectMembership: () => Effect.void,
          removeMembership: () => Effect.void,
        })
      )
    ),
    list,
    registrations,
  };
};

const makeHandler = async (
  layer: ReturnType<typeof makeApiLayer>["layer"],
  reviewerIdentityLayer: Layer.Layer<IdentityUsers> = layer,
  customerAuthenticationLayerOverride?: Layer.Layer<AccessTokenVerifier>,
  reviewerAuthenticationLayerOverride?: Layer.Layer<AccessTokenVerifier>,
  reviewerAccessLayer?: Layer.Layer<RegistrationReviewAccess>
) => {
  const { makeRegistrationReviewLayer, makeRegistrationSubmissionLayer } =
    await import("@repo/company-registration/http/handler");
  const { HttpRouter } = await import("effect/http");
  const defaultAuthenticationLayer = Layer.succeed(
    AccessTokenVerifier,
    AccessTokenVerifier.of({
      verify: (token) => {
        if (token === "invalid-token") {
          return Effect.fail(
            new AccessTokenInvalid({
              message: "Invalid token",
              reason: "invalidToken",
            })
          );
        }

        let permissions: readonly string[] = [
          "registration.read",
          "registration.decide",
        ];
        if (token === "read-token") {
          permissions = ["registration.read"];
        } else if (token === "decide-token") {
          permissions = ["registration.decide"];
        }

        return Effect.succeed(
          new VerifiedAccessToken({
            authUserId: AccessTokenAuthUserId.make("auth-reviewer-1"),
            organizationId:
              token === "no-organization-token"
                ? undefined
                : "admin-organization",
            permissions:
              token === "permission-check-failed-token"
                ? {
                    has: () => {
                      throw new Error("Native permission checker unavailable");
                    },
                  }
                : authPermissionsFrom(permissions),
          })
        );
      },
    })
  );

  const workflowLayer = Layer.succeed(
    RegistrationWorkflow,
    RegistrationWorkflow.of({
      resumeInvitation: (invitationId, event) =>
        Effect.tryPromise({
          catch: (cause) =>
            new RegistrationWorkflowInvitationResumeOutcomeUnknown({
              cause,
              invitationId,
              message: "Invitation workflow resume outcome is unknown",
            }),
          try: async () => {
            await workflowMocks.resumeInvitation(invitationId, event);
          },
        }),
      resumeReview: (registrationId, decision) =>
        Effect.tryPromise({
          catch: (cause) =>
            new RegistrationWorkflowResumeOutcomeUnknown({
              cause,
              message: "Workflow resume outcome is unknown",
              registrationId,
            }),
          try: async () => {
            await workflowMocks.resumeReview(registrationId, decision);
          },
        }),
      start: (registrationId) =>
        Effect.tryPromise({
          catch: (cause) =>
            new RegistrationWorkflowStartUnavailable({
              cause,
              message: "Workflow could not be started",
              registrationId,
            }),
          try: async () => await workflowMocks.start(registrationId),
        }).pipe(Effect.asVoid),
    })
  );

  const runtime = layer.pipe(Layer.provideMerge(workflowLayer));
  return HttpRouter.toWebHandler(
    Layer.merge(
      makeRegistrationSubmissionLayer({
        customerAuthenticationLayer:
          customerAuthenticationLayerOverride ?? defaultAuthenticationLayer,
        layer: runtime,
      }),
      makeRegistrationReviewLayer({
        layer: runtime,
        reviewerAccessLayer:
          reviewerAccessLayer ??
          organizationRegistrationReviewAccessLayer.pipe(
            Layer.provide(
              reviewerAuthenticationLayerOverride ?? defaultAuthenticationLayer
            ),
            Layer.provide(reviewerIdentityLayer)
          ),
      })
    ),
    { disableLogger: true }
  );
};

const emptyContext = () => Context.makeUnsafe<unknown>(new Map());

describe("Registration REST API", () => {
  beforeEach(() => {
    vi.resetModules();
    workflowMocks.resumeInvitation.mockReset();
    workflowMocks.resumeReview.mockReset();
    workflowMocks.start.mockReset();
  });

  test("POST /api/storefront/registrations creates an Effect registration and starts the workflow", async () => {
    const [defaultStorefront] = storeConfiguration;
    if (defaultStorefront === undefined) {
      throw new Error("Expected at least one configured Store");
    }
    const storefront =
      storeConfiguration.find(
        ({ isDefault, storeKey }) =>
          isDefault && storeKey !== defaultStorefront.storeKey
      ) ?? defaultStorefront;
    workflowMocks.start.mockResolvedValue({ id: "run-123" });
    const api = makeApiLayer();
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request("POST", "/api/storefront/registrations", registrationPayload, {
          "x-context-locale": storefront.locale,
        }),
        emptyContext()
      );
      const body = Schema.decodeUnknownSync(CreateRegistrationResponse)(
        await response.json()
      );

      expect(response.status).toBe(HTTP_CREATED);
      expect(body).toMatchObject({
        status: "awaiting_approval",
        storeKey: storefront.storeKey,
      });
      expect(api.registrations.get(body.registrationId)?.storeKey).toBe(
        storefront.storeKey
      );
      expect(workflowMocks.start).toHaveBeenCalledWith(body.registrationId);
    } finally {
      await dispose();
    }
  });

  test("POST /api/storefront/registrations rejects unsupported storefront locales", async () => {
    const api = makeApiLayer();
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request("POST", "/api/storefront/registrations", registrationPayload, {
          "x-context-locale": "xx-XX",
        }),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_BAD_REQUEST);
      expect(body).toMatchObject({
        _tag: "InputInvalid",
        issues: [{ path: ["x-context-locale"] }],
      });
      expect(api.registrations.size).toBe(0);
      expect(workflowMocks.start).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  test("POST /api/storefront/registrations maps preflight provider failures to the typed internal error", async () => {
    workflowMocks.start.mockResolvedValue({ id: "run-123" });
    const api = makeApiLayer([], {
      hasCustomerWithEmailFailure: new CommerceAccountUnavailable({
        message: "Commercetools unavailable",
      }),
    });
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request("POST", "/api/storefront/registrations", registrationPayload),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_SERVICE_UNAVAILABLE);
      expect(body).toStrictEqual({
        _tag: "RegistrationApiError",
        category: "unavailable",
        code: "registration.unavailable",
        message: "The registration service is temporarily unavailable.",
        recovery: "retry",
      });
      expect(JSON.stringify(body)).not.toContain("Commercetools unavailable");
      expect(workflowMocks.start).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  test("POST /api/storefront/registrations keeps recoverable identity provider outages typed", async () => {
    workflowMocks.start.mockResolvedValue({ id: "run-123" });
    const api = makeApiLayer([], {
      hasIdentityUserWithEmailFailure: new IdentityUserLookupFailure({
        cause: new TypeError("fetch failed"),
        message: "Private WorkOS transport diagnostic",
        operation: "hasUserWithEmail",
        reason: "unavailable",
      }),
    });
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request("POST", "/api/storefront/registrations", registrationPayload),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_SERVICE_UNAVAILABLE);
      expect(body).toStrictEqual({
        _tag: "RegistrationApiError",
        category: "unavailable",
        code: "registration.unavailable",
        message: "The registration service is temporarily unavailable.",
        recovery: "retry",
      });
      expect(JSON.stringify(body)).not.toContain("WorkOS");
      expect(workflowMocks.start).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  test("POST /api/storefront/registrations treats identity provider client failures as defects", async () => {
    workflowMocks.start.mockResolvedValue({ id: "run-123" });
    const api = makeApiLayer([], {
      hasIdentityUserWithEmailFailure: new IdentityUserLookupFailure({
        cause: new Error("invalid WorkOS credentials"),
        message: "Private WorkOS authentication diagnostic",
        operation: "hasUserWithEmail",
        reason: "unexpectedResponse",
      }),
    });
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request("POST", "/api/storefront/registrations", registrationPayload),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_INTERNAL_SERVER_ERROR);
      expect(body).toStrictEqual({
        _tag: "Unexpected",
        category: "unexpected",
        code: "unexpected",
        message: "Something went wrong.",
        recovery: "none",
      });
      expect(JSON.stringify(body)).not.toContain("WorkOS");
      expect(workflowMocks.start).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  test("POST /api/storefront/registrations compensates a failed workflow start and recommends retry", async () => {
    workflowMocks.start.mockRejectedValue(new Error("workflow unavailable"));
    const api = makeApiLayer();
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request("POST", "/api/storefront/registrations", registrationPayload),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_SERVICE_UNAVAILABLE);
      expect(body).toStrictEqual({
        _tag: "RegistrationApiError",
        category: "unavailable",
        code: "registration.unavailable",
        message:
          "We could not submit your registration right now. Please try again.",
        recovery: "retry",
      });
      expect(JSON.stringify(body)).not.toContain("workflow unavailable");
      expect(workflowMocks.start).toHaveBeenCalledOnce();
      expect(api.registrations.size).toBe(0);
    } finally {
      await dispose();
    }
  });

  test("POST /api/storefront/registrations rejects duplicate pending registration emails as field errors", async () => {
    workflowMocks.start.mockResolvedValue({ id: "run-123" });
    const existing = makeAwaitingRegistration(crypto.randomUUID(), {
      ...registrationPayload,
      vatId: "VAT-OTHER",
    });
    const api = makeApiLayer([existing]);
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request("POST", "/api/storefront/registrations", {
          ...registrationPayload,
          email: " ADA@example.com ",
        }),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_UNPROCESSABLE_ENTITY);
      expect(body).toMatchObject({
        _tag: "RegistrationApiValidationError",
        reasons: [
          {
            _tag: "DuplicateRegistrationEmail",
            code: "duplicateEmail",
            path: "email",
          },
        ],
      });
      expect(workflowMocks.start).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  test("POST /api/storefront/registrations rejects invalid VAT ids as field errors", async () => {
    workflowMocks.start.mockResolvedValue({ id: "run-123" });
    const api = makeApiLayer([], { invalidVatIds: ["VAT-123"] });
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request("POST", "/api/storefront/registrations", registrationPayload),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_UNPROCESSABLE_ENTITY);
      expect(body).toMatchObject({
        _tag: "RegistrationApiValidationError",
        reasons: [
          {
            _tag: "InvalidRegistrationVatId",
            code: "invalidVatId",
            path: "vatId",
          },
        ],
      });
      expect(workflowMocks.start).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  test("POST /api/storefront/registrations can return multiple validation reasons", async () => {
    workflowMocks.start.mockResolvedValue({ id: "run-123" });
    const existing = makeAwaitingRegistration(crypto.randomUUID(), {
      ...registrationPayload,
      vatId: "VAT-OTHER",
    });
    const api = makeApiLayer([existing], { invalidVatIds: ["VAT-123"] });
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request("POST", "/api/storefront/registrations", registrationPayload),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_UNPROCESSABLE_ENTITY);
      expect(body).toMatchObject({
        _tag: "RegistrationApiValidationError",
        reasons: [
          {
            _tag: "DuplicateRegistrationEmail",
            code: "duplicateEmail",
            path: "email",
          },
          {
            _tag: "InvalidRegistrationVatId",
            code: "invalidVatId",
            path: "vatId",
          },
        ],
      });
      expect(workflowMocks.start).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  test("POST /api/storefront/registrations can return field and unsupported country form validation reasons together", async () => {
    workflowMocks.start.mockResolvedValue({ id: "run-123" });
    const api = makeApiLayer([], {
      invalidVatIds: ["VAT-123"],
      supportedRegistrationCountries: ["CA"],
    });
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request("POST", "/api/storefront/registrations", registrationPayload),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_UNPROCESSABLE_ENTITY);
      expect(body).toMatchObject({
        _tag: "RegistrationApiValidationError",
        reasons: [
          {
            _tag: "InvalidRegistrationVatId",
            code: "invalidVatId",
            path: "vatId",
          },
          {
            _tag: "UnsupportedRegistrationCountry",
            code: "unsupportedRegistrationCountry",
            country: "US",
          },
        ],
      });
      expect(workflowMocks.start).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  test("POST /api/storefront/registrations rejects existing customer emails as field errors", async () => {
    workflowMocks.start.mockResolvedValue({ id: "run-123" });
    const api = makeApiLayer([], { hasCustomerWithEmail: true });
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request("POST", "/api/storefront/registrations", registrationPayload),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_UNPROCESSABLE_ENTITY);
      expect(body).toMatchObject({
        _tag: "RegistrationApiValidationError",
        reasons: [
          {
            _tag: "DuplicateRegistrationEmail",
            code: "duplicateEmail",
            path: "email",
          },
        ],
      });
      expect(workflowMocks.start).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  test("POST /api/storefront/registrations rejects existing WorkOS user emails as field errors", async () => {
    workflowMocks.start.mockResolvedValue({ id: "run-123" });
    const api = makeApiLayer([], { hasIdentityUserWithEmail: true });
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request("POST", "/api/storefront/registrations", registrationPayload),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_UNPROCESSABLE_ENTITY);
      expect(body).toMatchObject({
        _tag: "RegistrationApiValidationError",
        reasons: [
          {
            _tag: "DuplicateRegistrationEmail",
            code: "duplicateEmail",
            path: "email",
          },
        ],
      });
      expect(workflowMocks.start).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  describe("POST /api/storefront/registrations optional identity binding", () => {
    test("verifies customer registration tokens against the customer identity pool", async () => {
      workflowMocks.start.mockResolvedValue({ id: "run-123" });
      const api = makeApiLayer([], {
        hasIdentityUserWithEmail: true,
        identityUserEmail: registrationPayload.email,
      });
      const customerAuthentication = Layer.succeed(
        AccessTokenVerifier,
        AccessTokenVerifier.of({
          verify: () =>
            Effect.succeed(
              new VerifiedAccessToken({
                authUserId: AccessTokenAuthUserId.make("auth-customer-1"),
                permissions: authPermissionsFrom([]),
              })
            ),
        })
      );
      const reviewerAuthentication = Layer.succeed(
        AccessTokenVerifier,
        AccessTokenVerifier.of({
          verify: () =>
            Effect.fail(
              new AccessTokenInvalid({
                message: "Not an administrator token",
                reason: "invalidToken",
              })
            ),
        })
      );
      const { dispose, handler } = await makeHandler(
        api.layer,
        api.layer,
        customerAuthentication,
        reviewerAuthentication
      );

      try {
        const response = await handler(
          request(
            "POST",
            "/api/storefront/registrations",
            registrationPayload,
            {
              authorization: "Bearer customer-token",
            }
          ),
          emptyContext()
        );
        const body = Schema.decodeUnknownSync(CreateRegistrationResponse)(
          await response.json()
        );

        expect(response.status).toBe(HTTP_CREATED);
        expect(
          api.registrations.get(String(body.registrationId))
        ).toMatchObject({
          submittedByAuthUserId: "auth-customer-1",
        });
      } finally {
        await dispose();
      }
    });

    test("binds a matching verified identity instead of rejecting it", async () => {
      workflowMocks.start.mockResolvedValue({ id: "run-123" });
      const api = makeApiLayer([], {
        hasIdentityUserWithEmail: true,
        identityUserEmail: registrationPayload.email,
      });
      const { dispose, handler } = await makeHandler(api.layer);

      try {
        const response = await handler(
          request("POST", "/api/storefront/registrations", registrationPayload),
          emptyContext()
        );
        const body = Schema.decodeUnknownSync(CreateRegistrationResponse)(
          await response.json()
        );
        const stored = api.registrations.get(String(body.registrationId));

        expect(response.status).toBe(HTTP_CREATED);
        expect(stored).toMatchObject({
          submittedByAuthUserId: "auth-reviewer-1",
        });
        expect(workflowMocks.start).toHaveBeenCalledOnce();
      } finally {
        await dispose();
      }
    });

    test("reports an unavailable identity verifier", async () => {
      const api = makeApiLayer([], { hasIdentityUserWithEmail: true });
      const unavailableAuthentication = Layer.succeed(
        AccessTokenVerifier,
        AccessTokenVerifier.of({
          verify: () =>
            Effect.fail(
              new AccessTokenVerificationFailure({
                cause: new Error("identity provider unavailable"),
                message: "Identity provider unavailable",
                reason: "unavailable",
              })
            ),
        })
      );
      const { dispose, handler } = await makeHandler(
        api.layer,
        api.layer,
        unavailableAuthentication
      );

      try {
        const response = await handler(
          request("POST", "/api/storefront/registrations", registrationPayload),
          emptyContext()
        );
        const body = await response.text();

        expect(response.status).toBe(HTTP_SERVICE_UNAVAILABLE);
        expect(body).toContain('"_tag":"RegistrationApiError"');
        expect(workflowMocks.start).not.toHaveBeenCalled();
      } finally {
        await dispose();
      }
    });
  });

  test("GET /api/admin/registrations lists registrations without loading a reviewer profile", async () => {
    const registration = makeAwaitingRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration], {
      identityUserGetFailure: new IdentityUserNotFound({
        authUserId: AuthUserId.make("auth-reviewer-1"),
        message: "Reviewer profile was not found",
      }),
    });
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "GET",
          "/api/admin/registrations?status=awaiting_approval&search=Hydra"
        ),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_OK);
      expect(api.list).toHaveBeenCalledWith({
        search: "Hydra",
        status: "awaiting_approval",
      });
      expect(body).toMatchObject({
        items: [
          {
            companyName: "Hydra Supplies",
            registrationId: String(registration.id),
            status: "awaiting_approval",
          },
        ],
      });
    } finally {
      await dispose();
    }
  });

  test.each([
    { expectedStatus: HTTP_SERVICE_UNAVAILABLE, reason: "unavailable" },
    { expectedStatus: HTTP_INTERNAL_SERVER_ERROR, reason: "invalidData" },
  ] as const)(
    "GET /api/admin/registrations classifies $reason query failures",
    async ({ expectedStatus, reason }) => {
      const api = makeApiLayer([], {
        listFailure: new RegistrationQueryFailure({
          cause: new Error("private registration query diagnostic"),
          message: "Private registration query diagnostic",
          operation: "list",
          reason,
        }),
      });
      const { dispose, handler } = await makeHandler(api.layer);

      try {
        const response = await handler(
          request("GET", "/api/admin/registrations", undefined, {
            authorization: "Bearer read-token",
          }),
          emptyContext()
        );
        const body: unknown = await response.json();

        expect(response.status).toBe(expectedStatus);
        expect(JSON.stringify(body)).not.toContain(
          "private registration query diagnostic"
        );
        expect(body).toMatchObject(
          reason === "unavailable"
            ? { _tag: "RegistrationApiError", category: "unavailable" }
            : { _tag: "Unexpected", category: "unexpected" }
        );
      } finally {
        await dispose();
      }
    }
  );

  test.each(["", "1234567admin-token"])(
    "GET /api/admin/registrations rejects missing or malformed access token %j",
    async (authorization) => {
      const api = makeApiLayer();
      const { dispose, handler } = await makeHandler(api.layer);

      try {
        const response = await handler(
          request("GET", "/api/admin/registrations", undefined, {
            authorization,
          }),
          emptyContext()
        );

        expect(response.status).toBe(HTTP_UNAUTHORIZED);
      } finally {
        await dispose();
      }
    }
  );

  test("GET /api/admin/registrations requires registration.read permission", async () => {
    const api = makeApiLayer();
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request("GET", "/api/admin/registrations", undefined, {
          authorization: "Bearer decide-token",
        }),
        emptyContext()
      );

      expect(response.status).toBe(HTTP_FORBIDDEN);
    } finally {
      await dispose();
    }
  });

  describe("registration review permission capability", () => {
    test("GET /api/admin/registrations denies review grants without an active Admin organization", async () => {
      const api = makeApiLayer();
      const { dispose, handler } = await makeHandler(api.layer);
      try {
        const response = await handler(
          request("GET", "/api/admin/registrations", undefined, {
            authorization: "Bearer no-organization-token",
          }),
          emptyContext()
        );
        expect(response.status).toBe(HTTP_FORBIDDEN);
      } finally {
        await dispose();
      }
    });

    test("returns an authentication-unavailable response when permission resolution fails", async () => {
      const api = makeApiLayer();
      const { dispose, handler } = await makeHandler(api.layer);
      try {
        const response = await handler(
          request("GET", "/api/admin/registrations", undefined, {
            authorization: "Bearer permission-check-failed-token",
          }),
          emptyContext()
        );
        expect(response.status).toBe(503);
      } finally {
        await dispose();
      }
    });
  });

  test("GET /api/admin/registrations maps invalid cursors to bad requests", async () => {
    const api = makeApiLayer();
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request("GET", "/api/admin/registrations?cursor=not-a-cursor"),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_BAD_REQUEST);
      expect(body).toMatchObject({
        _tag: "RegistrationQueryInvalidCursor",
        message: "The registration cursor is invalid.",
      });
    } finally {
      await dispose();
    }
  });

  test("GET /api/admin/registrations/:id loads a registration through Registrations", async () => {
    const registration = makeAwaitingRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration]);
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request("GET", `/api/admin/registrations/${registration.id}`),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_OK);
      expect(api.get).toHaveBeenCalledWith(registration.id);
      expect(body).toHaveProperty("registrationId", registration.id);
    } finally {
      await dispose();
    }
  });

  test("registration review exposes configured policies and retains the approved pairing", async () => {
    workflowMocks.resumeReview.mockResolvedValue(undefined);
    const registration = makeAwaitingRegistration(crypto.randomUUID());
    const policy = Schema.decodeSync(CompanyPurchasingPolicy)({
      currency: "USD",
      key: "contractors-standard",
      label: "Contractors · Equipment",
      locale: "en-US",
      pricingGroupKey: "contractors",
      storeKey: registration.storeKey,
    });
    const api = makeApiLayer([registration], { purchasingPolicies: [policy] });
    const { dispose, handler } = await makeHandler(api.layer);
    try {
      const detail = await handler(
        request("GET", `/api/admin/registrations/${registration.id}`),
        emptyContext()
      );
      await expect(detail.json()).resolves.toMatchObject({
        purchasingPolicies: [policy],
      });

      const response = await handler(
        request("POST", `/api/admin/registrations/${registration.id}/approve`, {
          ...reviewerPayload,
          purchasingPolicyKey: policy.key,
        }),
        emptyContext()
      );
      expect(response.status).toBe(HTTP_OK);
      expect(workflowMocks.resumeReview).toHaveBeenCalledWith(registration.id, {
        decision: "approved",
        purchasingPolicyKey: policy.key,
        reason: reviewerPayload.reason,
        reviewer: reviewerWorkflowPayload,
      });
      expect(api.registrations.get(String(registration.id))).toMatchObject({
        decision: { purchasingPolicy: policy },
      });
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/approve resumes the deterministic workflow hook", async () => {
    workflowMocks.resumeReview.mockResolvedValue(undefined);
    const registration = makeAwaitingRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration]);
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/approve`,
          reviewerPayload
        ),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_OK);
      expect(body).toMatchObject({
        registrationId: String(registration.id),
        status: "approval_processing",
      });
      expect(workflowMocks.resumeReview).toHaveBeenCalledWith(registration.id, {
        decision: "approved",
        reason: "Looks good",
        reviewer: reviewerWorkflowPayload,
      });
      expect(api.registrations.get(String(registration.id))?.status).toBe(
        "approval_processing"
      );
    } finally {
      await dispose();
    }
  });

  test("registration decisions resolve reviewers from the isolated admin identity pool", async () => {
    workflowMocks.resumeReview.mockResolvedValue(undefined);
    const registration = makeAwaitingRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration]);
    const adminIdentityUsers = IdentityUsers.of({
      findByEmail: vi.fn<IdentityUsers["Service"]["findByEmail"]>(() =>
        Effect.succeed(Option.none())
      ),
      getById: vi.fn<IdentityUsers["Service"]["getById"]>((authUserId) =>
        Effect.succeed({
          authUserId,
          email: Redacted.make(Email.make("admin-reviewer@example.com"), {
            label: "email",
          }),
          name: "Admin Reviewer",
        })
      ),
      hasUserWithEmail: vi.fn<IdentityUsers["Service"]["hasUserWithEmail"]>(
        () => Effect.die("admin identity preflight must not be used")
      ),
    });
    const { dispose, handler } = await makeHandler(
      api.layer,
      Layer.succeed(IdentityUsers, adminIdentityUsers)
    );

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/approve`,
          reviewerPayload
        ),
        emptyContext()
      );

      expect(response.status).toBe(HTTP_OK);
      expect(adminIdentityUsers.getById).toHaveBeenCalledWith(
        AuthUserId.make("auth-reviewer-1")
      );
      expect(workflowMocks.resumeReview).toHaveBeenCalledWith(registration.id, {
        decision: "approved",
        reason: "Looks good",
        reviewer: {
          authUserId: "auth-reviewer-1",
          email: "admin-reviewer@example.com",
          name: "Admin Reviewer",
        },
      });
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/approve requires registration.decide permission", async () => {
    workflowMocks.resumeReview.mockResolvedValue(undefined);
    const registration = makeAwaitingRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration]);
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/approve`,
          reviewerPayload,
          { authorization: "Bearer read-token" }
        ),
        emptyContext()
      );

      expect(response.status).toBe(HTTP_FORBIDDEN);
      expect(workflowMocks.resumeReview).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/approve rejects a token whose identity no longer exists", async () => {
    workflowMocks.resumeReview.mockResolvedValue(undefined);
    const registration = makeAwaitingRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration], {
      identityUserGetFailure: new IdentityUserNotFound({
        authUserId: AuthUserId.make("auth-reviewer-1"),
        message: "Identity user auth-reviewer-1 was not found",
      }),
    });
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/approve`,
          reviewerPayload
        ),
        emptyContext()
      );

      expect(response.status).toBe(HTTP_UNAUTHORIZED);
      expect(workflowMocks.resumeReview).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/approve reports identity provider failures as unavailable", async () => {
    workflowMocks.resumeReview.mockResolvedValue(undefined);
    const registration = makeAwaitingRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration], {
      identityUserGetFailure: new IdentityUserLookupFailure({
        cause: new Error("WorkOS unavailable"),
        message: "WorkOS identity user getById failed",
        operation: "getById",
        reason: "unavailable",
      }),
    });
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/approve`,
          reviewerPayload
        ),
        emptyContext()
      );

      expect(response.status).toBe(HTTP_SERVICE_UNAVAILABLE);
      expect(workflowMocks.resumeReview).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/approve treats identity provider client failures as defects", async () => {
    workflowMocks.resumeReview.mockResolvedValue(undefined);
    const registration = makeAwaitingRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration], {
      identityUserGetFailure: new IdentityUserLookupFailure({
        cause: new Error("invalid WorkOS credentials"),
        message: "Private WorkOS authentication diagnostic",
        operation: "getById",
        reason: "unexpectedResponse",
      }),
    });
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/approve`,
          reviewerPayload
        ),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_INTERNAL_SERVER_ERROR);
      expect(body).toStrictEqual({
        _tag: "Unexpected",
        category: "unexpected",
        code: "unexpected",
        message: "Something went wrong.",
        recovery: "none",
      });
      expect(JSON.stringify(body)).not.toContain("WorkOS");
      expect(workflowMocks.resumeReview).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/approve moves accepted decisions out of awaiting approval list", async () => {
    workflowMocks.resumeReview.mockResolvedValue(undefined);
    const registration = makeAwaitingRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration]);
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/approve`,
          reviewerPayload
        ),
        emptyContext()
      );

      const response = await handler(
        request("GET", "/api/admin/registrations?status=awaiting_approval"),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_OK);
      expect(body).toHaveProperty("items", []);
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/reject does not resume workflow when transition conflicts", async () => {
    workflowMocks.resumeReview.mockResolvedValue(undefined);
    const registration = makeApprovedRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration]);
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/reject`,
          reviewerPayload
        ),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_CONFLICT);
      expect(body).toHaveProperty("_tag", "RegistrationAlreadyApproved");
      expect(workflowMocks.resumeReview).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/invitation/revoke persists and publishes revocation", async () => {
    workflowMocks.resumeInvitation.mockResolvedValue(undefined);
    const registration = makeApprovedRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration]);
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/invitation/revoke`
        ),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_OK);
      expect(body).toStrictEqual({
        onboardingStatus: "revoked",
        registrationId: String(registration.id),
      });
      expect(api.registrations.get(String(registration.id))).toMatchObject({
        onboardingStatus: "revoked",
      });
      expect(workflowMocks.resumeInvitation).toHaveBeenCalledWith(
        registration.invitationId,
        { event: "revoked" }
      );
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/invitation/revoke preserves InvitationExpired", async () => {
    const registration = makeApprovedRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration], {
      invitationRevokeFailure: new InvitationExpired({
        expiredAt: DateTime.toDateUtc(
          DateTime.makeUnsafe("2026-04-21T00:00:01.000Z")
        ),
        invitationId: requiredInvitationId(registration),
        message: "Invitation expired",
      }),
    });
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/invitation/revoke`
        ),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_CONFLICT);
      expect(body).toMatchObject({
        _tag: "InvitationExpired",
        category: "conflict",
        code: "registration.invitationExpired",
        expiredAt: "2026-04-21T00:00:01.000Z",
        invitationId: String(registration.invitationId),
        recovery: "none",
      });
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/invitation/revoke preserves InvitationNotFound", async () => {
    const registration = makeApprovedRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration], {
      invitationRevokeFailure: new InvitationNotFound({
        invitationId: requiredInvitationId(registration),
        message: "Invitation not found",
      }),
    });
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/invitation/revoke`
        ),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_NOT_FOUND);
      expect(body).toMatchObject({
        _tag: "InvitationNotFound",
        category: "not_found",
        code: "registration.invitationNotFound",
        invitationId: String(registration.invitationId),
        recovery: "refresh",
      });
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/invitation/revoke preserves InvitationConflict", async () => {
    const registration = makeApprovedRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration], {
      invitationRevokeFailure: new InvitationConflict({
        message: "Invitation already progressed",
      }),
    });
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/invitation/revoke`
        ),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_CONFLICT);
      expect(body).toStrictEqual({
        _tag: "InvitationConflict",
        category: "conflict",
        code: "registration.invitationConflict",
        message: "Invitation already progressed",
        recovery: "refresh",
      });
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/invitation/revoke preserves onboarding conflicts", async () => {
    const invited = makeApprovedRegistration(crypto.randomUUID());
    const registration = new ApprovedRegistration({
      _tag: "ApprovedRegistration",
      createdAt: invited.createdAt,
      decision: invited.decision,
      details: invited.details,
      id: invited.id,
      invitationId: invited.invitationId,
      onboarding: {
        acceptedAuthUserId: AuthUserId.make("accepted-user-1"),
        status: "accepted",
      },
      status: "approved",
      storeKey: invited.storeKey,
      updatedAt: invited.updatedAt,
    });
    const api = makeApiLayer([registration]);
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/invitation/revoke`
        ),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_CONFLICT);
      expect(body).toStrictEqual({
        _tag: "RegistrationOnboardingTransitionConflict",
        attemptedStatus: "revoked",
        category: "conflict",
        code: "registration.onboardingConflict",
        currentState: "accepted",
        message: `Cannot mark registration ${registration.id} onboarding as revoked from accepted`,
        recovery: "refresh",
        registrationId: String(registration.id),
      });
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/invitation/revoke preserves an unknown resume outcome", async () => {
    workflowMocks.resumeInvitation.mockRejectedValueOnce(
      new TypeError("response lost")
    );
    const registration = makeApprovedRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration]);
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/invitation/revoke`
        ),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_SERVICE_UNAVAILABLE);
      expect(body).toStrictEqual({
        _tag: "RegistrationWorkflowInvitationResumeOutcomeUnknown",
        category: "unavailable",
        code: "registration.invitationResumeOutcomeUnknown",
        invitationId: String(registration.invitationId),
        message: "Invitation workflow resume outcome is unknown",
        recovery: "refresh",
      });
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/invitation/revoke requires decision permission", async () => {
    const registration = makeApprovedRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration]);
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/invitation/revoke`,
          undefined,
          { authorization: "Bearer read-token" }
        ),
        emptyContext()
      );

      expect(response.status).toBe(HTTP_FORBIDDEN);
      expect(workflowMocks.resumeInvitation).not.toHaveBeenCalled();
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/approve can redeliver a saved decision after an uncertain wake", async () => {
    workflowMocks.resumeReview
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValue(undefined);
    const registration = makeAwaitingRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration]);
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/approve`,
          reviewerPayload
        ),
        emptyContext()
      );
      const body: unknown = await response.json();
      expect({
        body,
        status: response.status,
      }).toStrictEqual({
        body: {
          _tag: "RegistrationDecisionOutcomeUnknown",
          category: "unavailable",
          code: "registration.decisionOutcomeUnknown",
          message:
            "The decision was received, but processing could not be confirmed. Refresh before taking further action.",
          recovery: "refresh",
          registrationId: String(registration.id),
        },
        status: HTTP_SERVICE_UNAVAILABLE,
      });
      expect(api.registrations.get(registration.id)?._tag).toBe(
        "ApprovalProcessingRegistration"
      );
      const detail = await handler(
        request("GET", `/api/admin/registrations/${registration.id}`),
        emptyContext()
      );
      await expect(detail.json()).resolves.toMatchObject({
        pendingDecision: "approved",
        status: "approval_processing",
      });

      const retry = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/approve`,
          {}
        ),
        emptyContext()
      );
      expect(retry.status).toBe(HTTP_OK);
      const [saved] = workflowMocks.resumeReview.mock.calls;
      expect(workflowMocks.resumeReview.mock.calls).toEqual([saved, saved]);
    } finally {
      await dispose();
    }
  });

  test("POST /api/admin/registrations/:id/reject resumes the deterministic workflow hook", async () => {
    workflowMocks.resumeReview.mockResolvedValue(undefined);
    const registration = makeAwaitingRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration]);
    const { dispose, handler } = await makeHandler(api.layer);

    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/reject`,
          reviewerPayload
        ),
        emptyContext()
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(HTTP_OK);
      expect(body).toMatchObject({
        registrationId: String(registration.id),
        status: "approval_processing",
      });
      expect(workflowMocks.resumeReview).toHaveBeenCalledWith(registration.id, {
        decision: "rejected",
        reason: "Looks good",
        reviewer: reviewerWorkflowPayload,
      });
    } finally {
      await dispose();
    }
  });

  // Both review hosts enter the same HTTP handlers and durable review program.
  test("a selected reviewer adapter supplies the immutable audit actor to the shared workflow", async () => {
    workflowMocks.resumeReview.mockResolvedValue(undefined);
    const registration = makeAwaitingRegistration(crypto.randomUUID());
    const api = makeApiLayer([registration]);
    const actor = new RegistrationReviewerActor({
      actorType: "registration_reviewer",
      authUserId: AuthUserId.make("merchant-center:verified-merchant"),
      name: "Verified merchant",
    });
    const reviewAccess = Layer.succeed(
      RegistrationReviewAccess,
      RegistrationReviewAccess.of({
        authorize: () => Effect.succeed(actor),
        check: () => Effect.void,
      })
    );
    const { dispose, handler } = await makeHandler(
      api.layer,
      api.layer,
      undefined,
      undefined,
      reviewAccess
    );
    try {
      const response = await handler(
        request(
          "POST",
          `/api/admin/registrations/${registration.id}/approve`,
          {
            reason: "Reviewed",
            reviewer: {
              authUserId: "spoofed-user",
              email: "spoofed@example.com",
            },
          },
          { authorization: "Bearer merchant-exchange-token" }
        ),
        emptyContext()
      );
      expect(response.status).toBe(200);
      expect(workflowMocks.resumeReview).toHaveBeenCalledWith(registration.id, {
        decision: "approved",
        reason: "Reviewed",
        reviewer: { authUserId: actor.authUserId, name: actor.name },
      });
    } finally {
      await dispose();
    }
  });
});
