import { describe, expect, it } from "@effect/vitest";
import { CompanyPurchasingPolicyKey } from "@repo/commerce-core/domain/company-purchasing-policy";
import { CommerceAccounts } from "@repo/commerce-core/services/commerce-accounts";
import { CommerceAccountUnavailable } from "@repo/commerce-core/services/commerce-accounts";
import { CompanyPurchasingPolicies } from "@repo/commerce-core/services/company-purchasing-policies";
import { CompanyRegistrationEligibility } from "@repo/commerce-core/services/company-registration-eligibility";
import { CommerceLocale } from "@repo/commerce-core/store";
import { StoreKey } from "@repo/commerce-core/store";
import { RegistrationReviewerActor } from "@repo/company-registration/domain/actors";
import {
  AuthUserId,
  AcceptedAuthIdentity,
  Email,
  PersonName,
  CompanyName,
  AddressLine,
  City,
  PostalCode,
  CountryCode,
} from "@repo/company-registration/domain/identity";
import {
  CompanyRegistrationDetails,
  CompanyAddress,
} from "@repo/company-registration/domain/registration";
import {
  approveRegistration,
  acceptRegistrationInvitation,
  rejectRegistration,
} from "@repo/company-registration/programs/registration-onboarding";
import { CompanyMemberIdentityProjection } from "@repo/company-registration/services/company-member-identity-projection";
import { IdentityUsers } from "@repo/company-registration/services/identity-users";
import { invitationCapabilitiesLayerMemory } from "@repo/company-registration/services/invitations";
import { RegistrationQueries } from "@repo/company-registration/services/registration-queries";
import { Registrations } from "@repo/company-registration/services/registrations";
import { Effect, Layer, Redacted } from "effect";

import { registrationQueriesStorageLayer } from "../registration";
import {
  fixture,
  locationId,
  buyerRoleId,
  input,
} from "../testing/company-admin";
import {
  commerceAccountsLayerWith,
  companyRegistrationEligibilityLayer,
} from "./commerce-accounts";
import { companyStorageLayer } from "./storage";

const roles = {
  adminRoleIds: ["gid://shopify/CompanyContactRole/2"] as const,
  buyerRoleId,
};
const details = new CompanyRegistrationDetails({
  address: new CompanyAddress({
    streetName: Redacted.make(AddressLine.make("1 Main Street"), {
      label: "addressLine",
    }),
    city: Redacted.make(City.make("London"), { label: "city" }),
    postalCode: Redacted.make(PostalCode.make("SW1A 1AA"), {
      label: "postalCode",
    }),
    country: CountryCode.make("GB"),
  }),
  companyName: CompanyName.make("Equipment Supply"),
  contactFirstName: Redacted.make(PersonName.make("Buyer"), {
    label: "personName",
  }),
  contactLastName: Redacted.make(PersonName.make("One"), {
    label: "personName",
  }),
  email: Redacted.make(Email.make("buyer@example.com"), { label: "email" }),
});
const identity = {
  authUserId: AuthUserId.make("user-1"),
  email: details.email,
  firstName: details.contactFirstName,
  lastName: details.contactLastName,
  name: "Buyer One",
};
const reviewer = new RegistrationReviewerActor({
  actorType: "registration_reviewer",
  authUserId: AuthUserId.make("reviewer-1"),
  email: Redacted.make(Email.make("reviewer@example.com"), { label: "email" }),
  name: "Reviewer",
});
const accountLayer = (source: ReturnType<typeof fixture>) =>
  commerceAccountsLayerWith([], roles).pipe(
    Layer.provideMerge(source.layer),
    Layer.provide(source.store),
    Layer.provide(source.admin)
  );
const workflowLayer = (
  source: ReturnType<typeof fixture>,
  purchasing = CompanyPurchasingPolicies.layerManual
) => {
  const storage = companyStorageLayer("registration-tests").pipe(
    Layer.provide(source.admin)
  );
  return Layer.mergeAll(
    purchasing,
    accountLayer(source),
    Registrations.layerStorage.pipe(Layer.provide(storage)),
    registrationQueriesStorageLayer.pipe(Layer.provide(storage)),
    IdentityUsers.layerMemoryFrom([details.email], [identity]),
    invitationCapabilitiesLayerMemory,
    Layer.succeed(CompanyMemberIdentityProjection, {
      projectAcceptedInvitation: () => Effect.void,
      projectMembership: () => Effect.void,
      removeMembership: () => Effect.void,
    })
  );
};

describe("Shopify company administration", () => {
  it.effect(
    "persists explicit buying terms and reconciles assignment before granting the initial administrator access",
    () =>
      Effect.gen(function* () {
        const source = fixture();
        const policy = {
          key: CompanyPurchasingPolicyKey.make("gold-earthworks"),
          label: "Gold dealers / Earthworks",
          storeKey: StoreKey.make("default-store"),
          locale: CommerceLocale.make("en-US"),
          currency: "USD",
          pricingGroupKey: "gold-dealers",
        };
        let attempts = 0;
        const purchasing = Layer.succeed(CompanyPurchasingPolicies, {
          list: () => Effect.succeed([policy]),
          assign: ({ policy: approved }) =>
            Effect.gen(function* () {
              expect(approved).toEqual(policy);
              expect(source.writes).toEqual(["company-create"]);
              attempts += 1;
              if (attempts === 1) {
                return yield* new CommerceAccountUnavailable({
                  message: "Assignment response lost",
                });
              }
            }),
        });
        yield* Effect.gen(function* () {
          const registrations = yield* Registrations;
          const pending = yield* registrations.createAwaitingApproval({
            details,
            storeKey: policy.storeKey,
            submittedByAuthUserId: identity.authUserId,
          });
          const missing = yield* approveRegistration({
            actor: reviewer,
            registrationId: pending.id,
          }).pipe(Effect.flip);
          expect(missing._tag).toBe("RegistrationTransitionConflict");
          expect(source.writes).toEqual([]);
          const failure = yield* approveRegistration({
            actor: reviewer,
            registrationId: pending.id,
            purchasingPolicyKey: policy.key,
          }).pipe(Effect.flip);
          expect(failure._tag).toBe("CommerceAccountUnavailable");
          const saved = yield* registrations.get(pending.id);
          expect(
            saved._tag === "ApprovedRegistration" &&
              saved.decision.purchasingPolicy
          ).toEqual(policy);
          yield* approveRegistration({
            actor: reviewer,
            registrationId: pending.id,
            purchasingPolicyKey: policy.key,
          });
          expect(attempts).toBe(2);
          expect(source.writes).toEqual(["company-create", "assign"]);
        }).pipe(Effect.provide(workflowLayer(source, purchasing)));
      })
  );
  it.effect(
    "persists review decisions and provisions an initial native administrator exactly once",
    () =>
      Effect.gen(function* () {
        const source = fixture();
        yield* Effect.gen(function* () {
          const registrations = yield* Registrations;
          const pending = yield* registrations.createAwaitingApproval({
            details,
            storeKey: StoreKey.make("default-store"),
            submittedByAuthUserId: identity.authUserId,
          });
          const approved = yield* approveRegistration({
            actor: reviewer,
            registrationId: pending.id,
          });
          yield* approveRegistration({
            actor: reviewer,
            registrationId: pending.id,
          });
          const queries = yield* RegistrationQueries;
          const page = yield* queries.list({ status: "approved" });
          expect([approved.onboardingStatus, page.items.length]).toEqual([
            "accepted",
            1,
          ]);
          expect(source.writes).toEqual(["company-create", "assign"]);
          expect(
            source.customers
              .get("buyer@example.com")
              ?.contact?.roles.get(locationId)
          ).toBe(roles.adminRoleIds[0]);
          expect(source.nativeInputs[0]).toMatchObject({
            company: { name: "Equipment Supply" },
            companyLocation: {
              billingSameAsShipping: true,
              shippingAddress: { address1: "1 Main Street", countryCode: "GB" },
            },
          });
        }).pipe(Effect.provide(workflowLayer(source)));
      })
  );
  it.effect(
    "waits for verified invitation acceptance before provisioning an anonymous company application",
    () =>
      Effect.gen(function* () {
        const source = fixture();
        yield* Effect.gen(function* () {
          const registrations = yield* Registrations;
          const pending = yield* registrations.createAwaitingApproval({
            details,
            storeKey: StoreKey.make("default-store"),
          });
          const approved = yield* approveRegistration({
            actor: reviewer,
            registrationId: pending.id,
          });
          expect(source.writes).toEqual([]);
          if (!approved.invitationId) {
            return yield* Effect.die("Expected an invitation");
          }
          const queries = yield* RegistrationQueries;
          const found = yield* queries.findByInvitationId(
            approved.invitationId
          );
          yield* acceptRegistrationInvitation({
            acceptedIdentity: new AcceptedAuthIdentity({
              authUserId: identity.authUserId,
              email: identity.email,
              firstName: details.contactFirstName,
              lastName: details.contactLastName,
            }),
            invitationId: approved.invitationId,
            registrationId: found.id,
          });
          expect(source.writes).toEqual(["company-create", "assign"]);
        }).pipe(Effect.provide(workflowLayer(source)));
      })
  );
  it.effect(
    "rejects a registration without creating native company resources",
    () =>
      Effect.gen(function* () {
        const source = fixture();
        yield* Effect.gen(function* () {
          const registrations = yield* Registrations;
          const pending = yield* registrations.createAwaitingApproval({
            details,
            storeKey: StoreKey.make("default-store"),
          });
          const rejected = yield* rejectRegistration({
            actor: reviewer,
            reason: "Not approved",
            registrationId: pending.id,
          });
          const accounts = yield* CommerceAccounts;
          const failure = yield* accounts
            .createFromRegistration(rejected)
            .pipe(Effect.flip);
          expect([rejected.status, failure._tag]).toEqual([
            "rejected",
            "CommerceAccountUnavailable",
          ]);
          expect(source.writes).toEqual([]);
        }).pipe(Effect.provide(workflowLayer(source)));
      })
  );
  it.effect(
    "recovers company creation after a committed write loses its response",
    () =>
      Effect.gen(function* () {
        const source = fixture();
        source.loseCreation();
        yield* Effect.gen(function* () {
          const accounts = yield* CommerceAccounts;
          const approved = {
            _tag: "ApprovedRegistration" as const,
            details,
            id: "registration-1",
            storeKey: StoreKey.make("default-store"),
          };
          yield* accounts.createFromRegistration(approved).pipe(Effect.flip);
          const account = yield* accounts.createFromRegistration(approved);
          yield* accounts.linkRegistrantIdentity({
            acceptedIdentity: input.acceptedIdentity,
            commerceAccount: account,
          });
          expect([account.businessUnitId, account.customerId]).toEqual([
            locationId,
            "gid://shopify/Customer/1",
          ]);
          expect(source.writes).toEqual(["company-create", "assign"]);
        }).pipe(Effect.provide(accountLayer(source)));
      })
  );
  it.effect(
    "allows an unassigned SSO customer to apply and reuses that customer after approval",
    () =>
      Effect.gen(function* () {
        const source = fixture();
        source.customers.set("buyer@example.com", {
          email: "buyer@example.com",
          id: "gid://shopify/Customer/9",
        });
        const eligibility = companyRegistrationEligibilityLayer.pipe(
          Layer.provide(source.store),
          Layer.provide(source.admin)
        );
        const blocked = yield* CompanyRegistrationEligibility.pipe(
          Effect.flatMap((service) =>
            service.hasExistingAccount({
              authUserId: identity.authUserId,
              email: details.email,
            })
          ),
          Effect.provide(eligibility)
        );
        expect(blocked).toBeFalsy();
        yield* Effect.gen(function* () {
          const accounts = yield* CommerceAccounts;
          const account = yield* accounts.createFromRegistration({
            _tag: "ApprovedRegistration",
            details,
            id: "registration-1",
            storeKey: StoreKey.make("default-store"),
          });
          yield* accounts.linkRegistrantIdentity({
            acceptedIdentity: input.acceptedIdentity,
            commerceAccount: account,
          });
          expect(account.customerId).toBe("gid://shopify/Customer/9");
        }).pipe(Effect.provide(accountLayer(source)));
        expect(source.writes).toEqual(["company-create", "link", "assign"]);
      })
  );
});
