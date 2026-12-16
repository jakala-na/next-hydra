import { describe, expect, it } from "@effect/vitest";
import { CompanyPurchasingPolicyKey } from "@repo/commerce-core/domain/company-purchasing-policy";
import { CompanyPurchasingPolicies } from "@repo/commerce-core/services/company-purchasing-policies";
import { StoreKey } from "@repo/commerce-core/store";
import { CommerceLocale } from "@repo/commerce-core/store";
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
} from "../domain/identity";
import {
  CompanyAddress,
  CompanyRegistrationDetails,
} from "../domain/registration";
import {
  RegistrationWorkflow,
  RegistrationWorkflowResumeOutcomeUnknown,
} from "../services/registration-workflow";
import {
  Registrations,
  RegistrationTransitionConflict,
} from "../services/registrations";
import { acceptRegistrationReviewDecision } from "./registration-review";

const reviewer = new RegistrationReviewerActor({
  actorType: "registration_reviewer",
  authUserId: AuthUserId.make("auth-reviewer-1"),
  email: Redacted.make(Email.make("reviewer@example.com"), {
    label: "email",
  }),
  name: "Registration Reviewer",
});

const approval = new ApprovedDecision({
  actor: reviewer,
  decidedAt: new Date("2026-03-22T00:00:00.000Z"),
  decision: "approved",
});

const details = new CompanyRegistrationDetails({
  address: new CompanyAddress({
    city: Redacted.make(City.make("New York"), { label: "city" }),
    country: CountryCode.make("US"),
    postalCode: Redacted.make(PostalCode.make("10001"), {
      label: "postalCode",
    }),
    streetName: Redacted.make(AddressLine.make("1 Computation Way"), {
      label: "addressLine",
    }),
  }),
  companyName: CompanyName.make("Hydra Supplies"),
  contactFirstName: Redacted.make(PersonName.make("Ada"), {
    label: "personName",
  }),
  contactLastName: Redacted.make(PersonName.make("Lovelace"), {
    label: "personName",
  }),
  email: Redacted.make(Email.make("ada@example.com"), { label: "email" }),
});

const createRegistration = Effect.gen(function* () {
  const registrations = yield* Registrations;
  return yield* registrations.createAwaitingApproval({
    details,
    storeKey: StoreKey.make("default-store"),
  });
});

describe(acceptRegistrationReviewDecision, () => {
  it.effect(
    "requires a Store-specific policy and pins its terms before handing approval to the workflow",
    () =>
      Effect.gen(function* () {
        let policy = {
          key: CompanyPurchasingPolicyKey.make("gold-earthworks"),
          label: "Gold dealers / Earthworks",
          storeKey: StoreKey.make("default-store"),
          locale: CommerceLocale.make("en-US"),
          currency: "USD",
          pricingGroupKey: "gold-dealers",
        };
        const resumed: unknown[] = [];
        const purchasing = Layer.succeed(CompanyPurchasingPolicies, {
          list: () => Effect.succeed([policy]),
          assign: () =>
            Effect.die("Approval intake must not assign native resources"),
        });
        const workflow = Layer.succeed(RegistrationWorkflow, {
          start: () => Effect.void,
          resumeInvitation: () => Effect.void,
          resumeReview: (_id, decision) =>
            Effect.sync(() => {
              resumed.push(decision);
            }),
        });
        yield* Effect.gen(function* () {
          const registration = yield* createRegistration;
          const missing = yield* acceptRegistrationReviewDecision({
            decision: "approved",
            registrationId: registration.id,
            reviewer,
          }).pipe(Effect.flip);
          expect(missing._tag).toBe("RegistrationTransitionConflict");
          expect(resumed).toEqual([]);
          const accepted = yield* acceptRegistrationReviewDecision({
            decision: "approved",
            registrationId: registration.id,
            reviewer,
            purchasingPolicyKey: policy.key,
          });
          expect(
            accepted._tag === "ApprovalProcessingRegistration" &&
              accepted.decision.decision === "approved" &&
              accepted.decision.purchasingPolicy
          ).toEqual(policy);
          const expectedDecisions = [{ purchasingPolicyKey: policy.key }];
          policy = { ...policy, pricingGroupKey: "another-group" };
          const changed = yield* acceptRegistrationReviewDecision({
            decision: "approved",
            registrationId: registration.id,
            reviewer,
            purchasingPolicyKey:
              CompanyPurchasingPolicyKey.make("different-policy"),
          }).pipe(Effect.flip);
          expect(changed._tag).toBe("RegistrationTransitionConflict");
          expect(resumed).toMatchObject(expectedDecisions);
        }).pipe(
          Effect.provide(
            Layer.mergeAll(Registrations.layerMemory, purchasing, workflow)
          )
        );
      })
  );
  it.effect("marks approval processing before resuming workflow", () => {
    const resumed: unknown[] = [];

    return Effect.gen(function* () {
      const registration = yield* createRegistration;

      const accepted = yield* acceptRegistrationReviewDecision({
        decision: "approved",
        reason: "Looks good",
        registrationId: registration.id,
        reviewer,
      });
      const current = yield* Registrations.pipe(
        Effect.flatMap((registrations) => registrations.get(registration.id))
      );

      expect(accepted.status).toBe("approval_processing");
      expect(current.status).toBe("approval_processing");
      expect(resumed).toStrictEqual([
        {
          decision: {
            decision: "approved",
            reason: "Looks good",
            reviewer: {
              authUserId: "auth-reviewer-1",
              email: "reviewer@example.com",
              name: "Registration Reviewer",
            },
          },
          registrationId: registration.id,
        },
      ]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          CompanyPurchasingPolicies.layerManual,
          Registrations.layerMemory,
          Layer.succeed(
            RegistrationWorkflow,
            RegistrationWorkflow.of({
              resumeInvitation: () => Effect.die("not used"),
              resumeReview: (registrationId, decision) =>
                Effect.sync(() => resumed.push({ decision, registrationId })),
              start: () => Effect.die("not used"),
            })
          )
        )
      )
    );
  });

  it.effect("does not resume workflow when the transition conflicts", () => {
    const resumed: unknown[] = [];

    return Effect.gen(function* () {
      const registrations = yield* Registrations;
      const registration = yield* createRegistration;
      yield* registrations.markApprovalProcessing({
        decision: approval,
        registrationId: registration.id,
      });
      const exit = yield* acceptRegistrationReviewDecision({
        decision: "rejected",
        registrationId: registration.id,
        reviewer,
      }).pipe(Effect.exit);

      expect(Exit.isFailure(exit)).toBeTruthy();
      if (Exit.isFailure(exit)) {
        expect(exit.cause.toString()).toContain(
          RegistrationTransitionConflict.name
        );
      }
      expect(resumed).toStrictEqual([]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          CompanyPurchasingPolicies.layerManual,
          Registrations.layerMemory,
          Layer.succeed(
            RegistrationWorkflow,
            RegistrationWorkflow.of({
              resumeInvitation: () => Effect.die("not used"),
              resumeReview: (registrationId, decision) =>
                Effect.sync(() => resumed.push({ decision, registrationId })),
              start: () => Effect.die("not used"),
            })
          )
        )
      )
    );
  });

  it.effect(
    "redelivers the original decision when the first wake fails",
    () => {
      const resumed: unknown[] = [];

      return Effect.gen(function* () {
        const registration = yield* createRegistration;
        const first = yield* acceptRegistrationReviewDecision({
          decision: "approved",
          reason: "Original decision",
          registrationId: registration.id,
          reviewer,
        }).pipe(Effect.flip);
        expect(first).toBeInstanceOf(RegistrationWorkflowResumeOutcomeUnknown);

        const repeated = yield* acceptRegistrationReviewDecision({
          decision: "approved",
          reason: "Changed reason",
          registrationId: registration.id,
          reviewer: new RegistrationReviewerActor({
            actorType: "registration_reviewer",
            authUserId: AuthUserId.make("another-reviewer"),
            name: "Another Reviewer",
          }),
        });

        expect(repeated._tag).toBe("ApprovalProcessingRegistration");
        expect(resumed).toHaveLength(2);
        expect(resumed[1]).toStrictEqual(resumed[0]);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            CompanyPurchasingPolicies.layerManual,
            Registrations.layerMemory,
            Layer.succeed(
              RegistrationWorkflow,
              RegistrationWorkflow.of({
                resumeInvitation: () => Effect.die("not used"),
                resumeReview: (registrationId, decision) =>
                  Effect.gen(function* () {
                    resumed.push({ decision, registrationId });
                    if (resumed.length === 1) {
                      return yield* new RegistrationWorkflowResumeOutcomeUnknown(
                        {
                          cause: new Error("Could not wake workflow"),
                          message: "Workflow wake is unconfirmed",
                          registrationId,
                        }
                      );
                    }
                  }),
                start: () => Effect.die("not used"),
              })
            )
          )
        )
      );
    }
  );

  it.effect(
    "does not resume a consumed hook for a completed approval retry",
    () => {
      const resumed: unknown[] = [];

      return Effect.gen(function* () {
        const registrations = yield* Registrations;
        const registration = yield* createRegistration;
        yield* registrations.markApprovalProcessing({
          decision: approval,
          registrationId: registration.id,
        });
        yield* registrations.markApproved({
          decision: approval,
          invitationId: InvitationId.make("invitation-completed"),
          registrationId: registration.id,
        });

        const repeated = yield* acceptRegistrationReviewDecision({
          decision: "approved",
          registrationId: registration.id,
          reviewer,
        });

        expect(repeated._tag).toBe("ApprovedRegistration");
        expect(resumed).toStrictEqual([]);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            CompanyPurchasingPolicies.layerManual,
            Registrations.layerMemory,
            Layer.succeed(
              RegistrationWorkflow,
              RegistrationWorkflow.of({
                resumeInvitation: () => Effect.die("not used"),
                resumeReview: (registrationId, decision) =>
                  Effect.sync(() => resumed.push({ decision, registrationId })),
                start: () => Effect.die("not used"),
              })
            )
          )
        )
      );
    }
  );
});
