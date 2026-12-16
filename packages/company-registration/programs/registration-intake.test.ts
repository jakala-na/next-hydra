import { describe, expect, it } from "@effect/vitest";
import { CommerceCustomerId } from "@repo/commerce-core/domain/commerce-account";
import {
  CommerceAccountUnavailable,
  CommerceAccounts,
  CommerceCustomerIdNotFound,
} from "@repo/commerce-core/services/commerce-accounts";
import type { CommerceAccountRegistrationInput } from "@repo/commerce-core/services/commerce-accounts";
import { CompanyRegistrationEligibility } from "@repo/commerce-core/services/company-registration-eligibility";
import { StoreKey } from "@repo/commerce-core/store";
import type { Context } from "effect";
import { Effect, Exit, Layer, Redacted } from "effect";

import { RegistrationReviewerActor } from "../domain/actors";
import { ApprovedDecision } from "../domain/approval";
import {
  AddressLine,
  AuthUserId,
  City,
  CompanyName,
  CountryCode,
  Email,
  InvitationId,
  PersonName,
  PostalCode,
  VatId,
} from "../domain/identity";
import {
  ApprovedRegistration,
  AwaitingApprovalRegistration,
  CompanyAddress,
  CompanyRegistrationDetails,
} from "../domain/registration";
import type { Registration } from "../domain/registration";
import { IdentityUsers } from "../services/identity-users";
import { RegistrationMarketPolicy } from "../services/registration-market-policy";
import type { RegistrationQueryRecord } from "../services/registration-queries";
import {
  RegistrationWorkflow,
  RegistrationWorkflowStartOutcomeUnknown,
  RegistrationWorkflowStartUnavailable,
} from "../services/registration-workflow";
import { Registrations } from "../services/registrations";
import { VatValidator } from "../services/vat-validator";
import {
  DuplicateRegistrationEmail,
  InvalidRegistrationVatId,
  RegistrationIntakeValidationError,
  submitRegistrationForReview as submitRegistrationForReviewProgram,
  UnsupportedRegistrationCountry,
} from "./registration-intake";

const submitRegistrationForReview = (
  ...args: Parameters<typeof submitRegistrationForReviewProgram>
) =>
  submitRegistrationForReviewProgram(...args).pipe(
    Effect.provide(CompanyRegistrationEligibility.layerFromAccounts)
  );

const details = ({
  companyName = "Hydra Supplies",
  country = "US",
  email = "ada@example.com",
  vatId,
}: {
  readonly companyName?: string;
  readonly country?: string;
  readonly email?: string;
  readonly vatId?: string;
} = {}) =>
  new CompanyRegistrationDetails({
    companyName: CompanyName.make(companyName),
    ...(vatId
      ? {
          vatId: Redacted.make(VatId.make(vatId), { label: "vatId" }),
        }
      : {}),
    contactFirstName: Redacted.make(PersonName.make("Ada"), {
      label: "personName",
    }),
    contactLastName: Redacted.make(PersonName.make("Lovelace"), {
      label: "personName",
    }),
    email: Redacted.make(Email.make(email), { label: "email" }),
    address: new CompanyAddress({
      city: Redacted.make(City.make("New York"), { label: "city" }),
      country: CountryCode.make(country),
      postalCode: Redacted.make(PostalCode.make("10001"), {
        label: "postalCode",
      }),
      streetName: Redacted.make(AddressLine.make("1 Computation Way"), {
        label: "addressLine",
      }),
    }),
  });

const record = (registration: Registration): RegistrationQueryRecord => ({
  createdAt: registration.createdAt,
  id: String(registration.id),
  lastModifiedAt: registration.updatedAt,
  registration,
});

const makeAwaiting = (email: string, submittedByAuthUserId?: AuthUserId) =>
  new AwaitingApprovalRegistration({
    _tag: "AwaitingApprovalRegistration",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    details: details({ email }),
    id: "registration-existing" as AwaitingApprovalRegistration["id"],
    status: "awaiting_approval",
    storeKey: StoreKey.make("default-store"),
    ...(submittedByAuthUserId === undefined ? {} : { submittedByAuthUserId }),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  });

const makeApproved = (
  email: string,
  onboardingStatus: "invited" | "accepted" | "expired" | "revoked"
) => {
  const registration = makeAwaiting(email);

  return new ApprovedRegistration({
    _tag: "ApprovedRegistration",
    createdAt: registration.createdAt,
    decision: new ApprovedDecision({
      actor: new RegistrationReviewerActor({
        actorType: "registration_reviewer",
        authUserId: AuthUserId.make("reviewer-1"),
        email: Redacted.make(Email.make("reviewer@example.com"), {
          label: "email",
        }),
        name: "Reviewer",
      }),
      decidedAt: new Date("2026-01-02T00:00:00.000Z"),
      decision: "approved",
    }),
    details: registration.details,
    id: registration.id,
    invitationId: InvitationId.make(`${onboardingStatus}-invitation`),
    onboarding:
      onboardingStatus === "accepted"
        ? {
            acceptedAuthUserId: AuthUserId.make("accepted-user-1"),
            status: onboardingStatus,
          }
        : { status: onboardingStatus },
    status: "approved",
    storeKey: registration.storeKey,
    updatedAt: new Date("2026-02-02T00:00:00.000Z"),
  });
};

const commerceAccountsLayer = ({
  failure,
  hasCustomerForAuthUserId = false,
  hasCustomerWithEmail = false,
}: {
  readonly failure?: CommerceAccountUnavailable;
  readonly hasCustomerForAuthUserId?: boolean;
  readonly hasCustomerWithEmail?: boolean;
} = {}) =>
  Layer.succeed(
    CommerceAccounts,
    CommerceAccounts.of({
      addAssociate: () => Effect.die("not used"),
      createFromRegistration: (
        _registration: CommerceAccountRegistrationInput
      ) => Effect.die("not used"),
      getCustomerIdByAuthUserId: (authUserId) =>
        hasCustomerForAuthUserId
          ? Effect.succeed(CommerceCustomerId.make(`customer-${authUserId}`))
          : Effect.fail(
              new CommerceCustomerIdNotFound({
                authUserId,
                message: "Commerce customer does not exist for auth user",
              })
            ),
      getCustomerProfile: () => Effect.die("not used"),
      hasCustomerWithEmail: () =>
        failure ? Effect.fail(failure) : Effect.succeed(hasCustomerWithEmail),
      linkRegistrantIdentity: () => Effect.die("not used"),
      listBusinessUnitMembershipsForCustomerInStore: () =>
        Effect.die("not used"),
    })
  );

const layerWithRecords = (
  records: readonly RegistrationQueryRecord[],
  {
    commerceFailure,
    hasCustomerForAuthUserId = false,
    hasCustomerWithEmail = false,
    identityEmails = [],
    invalidVatIds = [],
    supportedCountries = ["US"],
    workflow = RegistrationWorkflow.of({
      resumeInvitation: () => Effect.die("not used"),
      resumeReview: () => Effect.die("not used"),
      start: () => Effect.void,
    }),
  }: {
    readonly commerceFailure?: CommerceAccountUnavailable;
    readonly hasCustomerForAuthUserId?: boolean;
    readonly hasCustomerWithEmail?: boolean;
    readonly identityEmails?: readonly string[];
    readonly invalidVatIds?: readonly string[];
    readonly supportedCountries?: readonly string[];
    readonly workflow?: Context.Service.Shape<typeof RegistrationWorkflow>;
  } = {}
) =>
  Layer.mergeAll(
    Layer.succeed(RegistrationWorkflow, workflow),
    Registrations.layerMemoryFrom(
      records.map(({ registration }) => registration)
    ),
    commerceAccountsLayer({
      hasCustomerForAuthUserId,
      hasCustomerWithEmail,
      ...(commerceFailure === undefined ? {} : { failure: commerceFailure }),
    }),
    IdentityUsers.layerMemoryFrom(
      identityEmails.map((email) =>
        Redacted.make(Email.make(email), { label: "email" })
      )
    ),
    RegistrationMarketPolicy.layerMemoryFrom({
      supportedCountries: supportedCountries.map((country) =>
        CountryCode.make(country)
      ),
    }),
    VatValidator.layerMemoryFrom({ invalidVatIds })
  );

describe(submitRegistrationForReview, () => {
  it.effect(
    "creates an awaiting approval Registration when eligibility passes",
    () =>
      Effect.gen(function* () {
        const registration = yield* submitRegistrationForReview({
          details: details(),
          storeKey: StoreKey.make("de-fr-uk"),
        });

        expect(registration._tag).toBe("AwaitingApprovalRegistration");
        expect(registration.details.companyName).toBe(
          CompanyName.make("Hydra Supplies")
        );
        expect(registration.storeKey).toBe("de-fr-uk");
      }).pipe(Effect.provide(layerWithRecords([])))
  );

  it.effect(
    "discards the registration when the workflow cannot be started",
    () => {
      const workflowFailure = new RegistrationWorkflowStartUnavailable({
        cause: new Error("workflow queue unavailable"),
        message: "Registration workflow could not be started",
        registrationId:
          "registration-pending" as AwaitingApprovalRegistration["id"],
      });
      const workflow = RegistrationWorkflow.of({
        resumeInvitation: () => Effect.die("not used"),
        resumeReview: () => Effect.die("not used"),
        start: (registrationId) =>
          Effect.fail(
            new RegistrationWorkflowStartUnavailable({
              cause: workflowFailure.cause,
              message: workflowFailure.message,
              registrationId,
            })
          ),
      });

      return Effect.gen(function* () {
        const error = yield* submitRegistrationForReview({
          details: details(),
          storeKey: StoreKey.make("default-store"),
        }).pipe(Effect.flip);
        const registrations = yield* Registrations;

        expect(error).toBeInstanceOf(RegistrationWorkflowStartUnavailable);
        if (!(error instanceof RegistrationWorkflowStartUnavailable)) {
          return yield* Effect.die("Expected workflow start failure");
        }
        const persisted = yield* registrations
          .get(error.registrationId)
          .pipe(Effect.exit);
        expect(Exit.isFailure(persisted)).toBeTruthy();
      }).pipe(Effect.provide(layerWithRecords([], { workflow })));
    }
  );

  it.effect(
    "retains the registration when workflow admission is uncertain",
    () => {
      const workflow = RegistrationWorkflow.of({
        resumeInvitation: () => Effect.die("not used"),
        resumeReview: () => Effect.die("not used"),
        start: (registrationId) =>
          Effect.fail(
            new RegistrationWorkflowStartOutcomeUnknown({
              cause: new Error("The queue did not confirm admission"),
              message: "Registration workflow start could not be confirmed",
              registrationId,
            })
          ),
      });

      return Effect.gen(function* () {
        const failure = yield* submitRegistrationForReview({
          details: details(),
          storeKey: StoreKey.make("default-store"),
        }).pipe(Effect.flip);
        const registrations = yield* Registrations;

        if (failure._tag !== "RegistrationWorkflowStartOutcomeUnknown") {
          return yield* Effect.die(failure);
        }

        const persisted = yield* registrations.get(failure.registrationId);
        expect(persisted.status).toBe("awaiting_approval");
      }).pipe(Effect.provide(layerWithRecords([], { workflow })));
    }
  );

  it.effect(
    "rejects duplicate pending Registration emails before creating",
    () =>
      Effect.gen(function* () {
        const error = yield* submitRegistrationForReview({
          details: details({ email: " ADA@example.com " }),
          storeKey: StoreKey.make("default-store"),
        }).pipe(Effect.flip);
        const registrations = yield* Registrations;

        expect(error).toBeInstanceOf(RegistrationIntakeValidationError);
        if (error instanceof RegistrationIntakeValidationError) {
          expect(error.reasons[0]).toBeInstanceOf(DuplicateRegistrationEmail);
        }

        const remaining = yield* registrations.list({});
        expect(remaining.items).toHaveLength(1);
        expect(remaining.items[0]?.registration.id).toBe(
          "registration-existing"
        );
      }).pipe(
        Effect.provide(
          layerWithRecords([record(makeAwaiting("ada@example.com"))])
        )
      )
  );

  it.effect(
    "rejects duplicate emails while an approved invitation is active",
    () =>
      Effect.gen(function* () {
        const error = yield* submitRegistrationForReview({
          details: details({ email: " ADA@example.com " }),
          storeKey: StoreKey.make("default-store"),
        }).pipe(Effect.flip);

        expect(error).toBeInstanceOf(RegistrationIntakeValidationError);
        if (error instanceof RegistrationIntakeValidationError) {
          expect(error.reasons[0]).toBeInstanceOf(DuplicateRegistrationEmail);
        }
      }).pipe(
        Effect.provide(
          layerWithRecords([record(makeApproved("ada@example.com", "invited"))])
        )
      )
  );

  it.effect(
    "allows a new Registration after the prior invitation expires without provisioning",
    () =>
      Effect.gen(function* () {
        const registration = yield* submitRegistrationForReview({
          details: details({ email: " ADA@example.com " }),
          storeKey: StoreKey.make("default-store"),
        });

        expect(registration._tag).toBe("AwaitingApprovalRegistration");
      }).pipe(
        Effect.provide(
          layerWithRecords([record(makeApproved("ada@example.com", "expired"))])
        )
      )
  );

  it.effect(
    "allows a verified existing identity to submit its own registration",
    () => {
      const submittedByAuthUserId = AuthUserId.make("auth-existing-1");

      return Effect.gen(function* () {
        const registration = yield* submitRegistrationForReview({
          details: details(),
          storeKey: StoreKey.make("default-store"),
          submittedByAuthUserId,
        });

        expect(registration.submittedByAuthUserId).toBe(submittedByAuthUserId);
      }).pipe(
        Effect.provide(
          layerWithRecords([], { identityEmails: ["ada@example.com"] })
        )
      );
    }
  );

  it.effect(
    "allows the accepted identity to register again after its Commerce customer is retired",
    () => {
      const submittedByAuthUserId = AuthUserId.make("accepted-user-1");

      return Effect.gen(function* () {
        const registration = yield* submitRegistrationForReview({
          details: details(),
          storeKey: StoreKey.make("default-store"),
          submittedByAuthUserId,
        });

        expect(registration.submittedByAuthUserId).toBe(submittedByAuthUserId);
      }).pipe(
        Effect.provide(
          layerWithRecords(
            [record(makeApproved("ada@example.com", "accepted"))],
            { identityEmails: ["ada@example.com"] }
          )
        )
      );
    }
  );

  it.effect(
    "blocks a surviving Commerce customer by immutable auth identity after an email change",
    () => {
      const submittedByAuthUserId = AuthUserId.make("accepted-user-1");

      return Effect.gen(function* () {
        const error = yield* submitRegistrationForReview({
          details: details({ email: "new-address@example.com" }),
          storeKey: StoreKey.make("default-store"),
          submittedByAuthUserId,
        }).pipe(Effect.flip);

        expect(error).toBeInstanceOf(RegistrationIntakeValidationError);
        if (error instanceof RegistrationIntakeValidationError) {
          expect(error.reasons[0]).toBeInstanceOf(DuplicateRegistrationEmail);
        }
      }).pipe(
        Effect.provide(
          layerWithRecords([], {
            hasCustomerForAuthUserId: true,
            identityEmails: ["new-address@example.com"],
          })
        )
      );
    }
  );

  it.effect(
    "blocks a pending Registration by immutable auth identity after an email change",
    () => {
      const submittedByAuthUserId = AuthUserId.make("pending-user-1");

      return Effect.gen(function* () {
        const error = yield* submitRegistrationForReview({
          details: details({ email: "new-address@example.com" }),
          storeKey: StoreKey.make("default-store"),
          submittedByAuthUserId,
        }).pipe(Effect.flip);

        expect(error).toBeInstanceOf(RegistrationIntakeValidationError);
        if (error instanceof RegistrationIntakeValidationError) {
          expect(error.reasons[0]).toBeInstanceOf(DuplicateRegistrationEmail);
        }
      }).pipe(
        Effect.provide(
          layerWithRecords([
            record(
              makeAwaiting("old-address@example.com", submittedByAuthUserId)
            ),
          ])
        )
      );
    }
  );

  it.effect(
    "returns all validation reasons from provider-independent eligibility checks",
    () =>
      Effect.gen(function* () {
        const error = yield* submitRegistrationForReview({
          details: details({ country: "US", vatId: "VAT-INVALID" }),
          storeKey: StoreKey.make("default-store"),
        }).pipe(Effect.flip);

        expect(error).toBeInstanceOf(RegistrationIntakeValidationError);
        if (error instanceof RegistrationIntakeValidationError) {
          expect(error.reasons.map((reason) => reason._tag)).toStrictEqual([
            "DuplicateRegistrationEmail",
            "InvalidRegistrationVatId",
            "UnsupportedRegistrationCountry",
          ]);
          expect(error.reasons[0]).toBeInstanceOf(DuplicateRegistrationEmail);
          expect(error.reasons[1]).toBeInstanceOf(InvalidRegistrationVatId);
          expect(error.reasons[2]).toBeInstanceOf(
            UnsupportedRegistrationCountry
          );
        }
      }).pipe(
        Effect.provide(
          layerWithRecords([], {
            hasCustomerWithEmail: true,
            invalidVatIds: ["VAT-INVALID"],
            supportedCountries: ["CA"],
          })
        )
      )
  );

  it.effect("keeps provider lookup failures in the typed error channel", () =>
    Effect.gen(function* () {
      const error = yield* submitRegistrationForReview({
        details: details(),
        storeKey: StoreKey.make("default-store"),
      }).pipe(Effect.flip);

      expect(error).toMatchObject({
        _tag: "CommerceAccountUnavailable",
        message: "commerce unavailable",
      });
    }).pipe(
      Effect.provide(
        layerWithRecords([], {
          commerceFailure: new CommerceAccountUnavailable({
            message: "commerce unavailable",
          }),
        })
      )
    )
  );
});
