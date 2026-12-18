import path from "node:path";

import { StoreKey } from "@repo/commerce-core/store";
import { Database } from "@repo/db";
import { migrateDatabase } from "@repo/db/migrations";
import { sql } from "@repo/db/orm";
import {
  DateTime,
  Effect,
  Exit,
  Layer,
  ManagedRuntime,
  Redacted,
} from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CompanyActor, RegistrationReviewerActor } from "../domain/actors";
import { ApprovedDecision, RejectedDecision } from "../domain/approval";
import {
  AcceptedAuthIdentity,
  AddressLine,
  AuthUserId,
  City,
  CompanyMemberInvitationId,
  CompanyName,
  CommerceBusinessUnitId,
  Email,
  InvitationId,
  PersonName,
  PostalCode,
  CountryCode,
} from "../domain/identity";
import {
  CompanyMemberIntent,
  PendingCompanyMemberInvitation,
  RegistrationApprovalIntent,
} from "../domain/invitations";
import {
  CompanyAddress,
  CompanyRegistrationDetails,
} from "../domain/registration";
import { Invitations } from "../services/company-invitations";
import { Registrations } from "../services/registrations";
import { invitationsPostgresLayer } from "./invitations";
import { registrationsPostgresLayer } from "./registrations";

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const details = (email: string, companyName = "Equipment Supply") =>
  new CompanyRegistrationDetails({
    address: new CompanyAddress({
      city: Redacted.make(City.make("Boston"), { label: "city" }),
      country: CountryCode.make("US"),
      postalCode: Redacted.make(PostalCode.make("02110"), {
        label: "postalCode",
      }),
      streetName: Redacted.make(AddressLine.make("42 Main Street"), {
        label: "addressLine",
      }),
    }),
    companyName: CompanyName.make(companyName),
    contactFirstName: Redacted.make(PersonName.make("Ada"), {
      label: "personName",
    }),
    contactLastName: Redacted.make(PersonName.make("Buyer"), {
      label: "personName",
    }),
    email: Redacted.make(Email.make(email), { label: "email" }),
  });
const reviewer = new RegistrationReviewerActor({
  actorType: "registration_reviewer",
  authUserId: AuthUserId.make("reviewer"),
  email: Redacted.make(Email.make("reviewer@example.test"), { label: "email" }),
  name: "Reviewer",
});
const schema = `registration_test_${crypto.randomUUID().replaceAll("-", "")}`;
const database = Database.layerWithConfig({
  maxConnections: 5,
  startupParameters: { search_path: schema },
  url: Redacted.make(url ?? "postgres://unused"),
});
const runtime = ManagedRuntime.make(
  Layer.mergeAll(registrationsPostgresLayer, invitationsPostgresLayer).pipe(
    Layer.provideMerge(database)
  )
);

suite("Postgres company account persistence", () => {
  beforeAll(async () => {
    await runtime.runPromise(
      Effect.gen(function* () {
        const db = yield* Database;
        yield* db.execute(sql.raw(`CREATE SCHEMA "${schema}"`));
        yield* migrateDatabase({
          migrationsFolder: path.join(import.meta.dirname, "migrations"),
          migrationsSchema: schema,
        });
      })
    );
  });

  afterAll(async () => {
    try {
      await runtime.runPromise(
        Effect.gen(function* () {
          const db = yield* Database;
          yield* db.execute(sql.raw(`DROP SCHEMA "${schema}" CASCADE`));
        })
      );
    } finally {
      await runtime.dispose();
    }
  });

  it("round trips domain fields and lifecycle decisions through the same service", async () => {
    await runtime.runPromise(
      Effect.gen(function* () {
        const registrations = yield* Registrations;
        const created = yield* registrations.createAwaitingApproval({
          details: details("lifecycle@example.test"),
          storeKey: StoreKey.make("us"),
        });
        const read = yield* registrations.get(created.id);
        expect(Redacted.value(read.details.address.streetName)).toBe(
          "42 Main Street"
        );
        const approved = yield* registrations.markApproved({
          decision: new ApprovedDecision({
            actor: reviewer,
            decidedAt: yield* DateTime.nowAsDate,
            decision: "approved",
          }),
          invitationId: InvitationId.make("delivery-lifecycle"),
          registrationId: created.id,
        });
        const { invitationId } = approved;
        if (invitationId === undefined) {
          return yield* Effect.die(new Error("Expected invitation identity"));
        }
        expect((yield* registrations.findByInvitationId(invitationId)).id).toBe(
          created.id
        );
        yield* registrations.markOnboardingStatus({
          acceptedAuthUserId: AuthUserId.make("buyer"),
          registrationId: created.id,
          status: "accepted",
        });
        expect(
          yield* registrations.hasBlockingEmail(created.details.email)
        ).toBeTruthy();
        expect(
          yield* registrations.hasBlockingEmail(
            created.details.email,
            AuthUserId.make("buyer")
          )
        ).toBeFalsy();
      })
    );
  });

  it("filters in SQL, escapes literal search, and paginates without duplicate rows", async () => {
    await runtime.runPromise(
      Effect.gen(function* () {
        const registrations = yield* Registrations;
        for (let i = 0; i < 3; i += 1) {
          yield* registrations.createAwaitingApproval({
            details: details(`paging-${i}@example.test`, `Search 50%_ ${i}`),
            storeKey: StoreKey.make("eu"),
          });
        }
        const first = yield* registrations.list({
          limit: 2,
          search: "50%_",
          sort: { direction: "asc", field: "createdAt" },
          status: "awaiting_approval",
        });
        expect(first.items).toHaveLength(2);
        expect(first.nextCursor).toBeDefined();
        if (first.nextCursor === undefined) {
          return yield* Effect.die(new Error("Expected next cursor"));
        }
        const second = yield* registrations.list({
          cursor: first.nextCursor,
          limit: 2,
          search: "50%_",
          sort: { direction: "asc", field: "createdAt" },
          status: "awaiting_approval",
        });
        expect(second.items).toHaveLength(1);
        expect(
          new Set([...first.items, ...second.items].map(({ id }) => id)).size
        ).toBe(3);
      })
    );
  });

  it("serializes concurrent duplicate submissions", async () => {
    const operation = Effect.gen(function* () {
      const registrations = yield* Registrations;
      return yield* registrations.createAwaitingApproval({
        details: details("concurrent@example.test"),
        storeKey: StoreKey.make("us"),
      });
    });
    const outcomes = await Promise.all([
      runtime.runPromiseExit(operation),
      runtime.runPromiseExit(operation),
    ]);
    expect(
      outcomes.filter((outcome) => outcome._tag === "Success")
    ).toHaveLength(1);
    expect(outcomes.filter(Exit.isFailure)).toHaveLength(1);
    const failure = outcomes.find(Exit.isFailure);
    expect(
      failure && Exit.isFailure(failure) ? failure.cause.toString() : ""
    ).toContain("RegistrationIntakeValidationError");
    const records = await runtime.runPromise(
      Effect.gen(function* () {
        return yield* (yield* Registrations).list({
          search: "concurrent@example.test",
        });
      })
    );
    expect(records.items).toHaveLength(1);
  });

  it("rejects conflicting concurrent lifecycle transitions", async () => {
    const created = await runtime.runPromise(
      Effect.gen(function* () {
        return yield* (yield* Registrations).createAwaitingApproval({
          details: details("race@example.test"),
          storeKey: StoreKey.make("us"),
        });
      })
    );
    const outcomes = await Promise.all([
      runtime.runPromiseExit(
        Effect.gen(function* () {
          return yield* (yield* Registrations).markApproved({
            decision: new ApprovedDecision({
              actor: reviewer,
              decidedAt: yield* DateTime.nowAsDate,
              decision: "approved",
            }),
            invitationId: InvitationId.make("race-delivery"),
            registrationId: created.id,
          });
        })
      ),
      runtime.runPromiseExit(
        Effect.gen(function* () {
          return yield* (yield* Registrations).markRejected({
            decision: new RejectedDecision({
              actor: reviewer,
              decidedAt: yield* DateTime.nowAsDate,
              decision: "rejected",
            }),
            registrationId: created.id,
          });
        })
      ),
    ]);
    expect(
      outcomes.filter((outcome) => outcome._tag === "Success")
    ).toHaveLength(1);
  });

  it("persists company invitations and resolves only the selected company's records", async () => {
    await runtime.runPromise(
      Effect.gen(function* () {
        const invitations = yield* Invitations;
        const businessUnitId = CommerceBusinessUnitId.make("company-a");
        const actor = new CompanyActor({
          actorType: "company",
          authUserId: AuthUserId.make("manager"),
          businessUnitId,
          email: Redacted.make(Email.make("manager@example.test"), {
            label: "email",
          }),
          roles: ["admin"],
        });
        const invitation = new PendingCompanyMemberInvitation({
          createdAt: yield* DateTime.nowAsDate,
          expiresAt: DateTime.toDateUtc(
            DateTime.add(yield* DateTime.now, { minutes: 1 })
          ),
          id: InvitationId.make("native-member-delivery"),
          intent: new CompanyMemberIntent({
            businessUnitId,
            companyMemberInvitationId:
              CompanyMemberInvitationId.make("member-invitation"),
            intent: "company_member",
            inviteeEmail: Redacted.make(Email.make("member@example.test"), {
              label: "email",
            }),
            inviteeName: {
              firstName: Redacted.make(PersonName.make("Member"), {
                label: "personName",
              }),
              lastName: Redacted.make(PersonName.make("Buyer"), {
                label: "personName",
              }),
            },
            roles: ["buyer"],
          }),
          issuedBy: actor,
        });
        yield* invitations.recordIssued(invitation);
        expect(
          (yield* invitations.listByBusinessUnit(businessUnitId)).map(
            ({ id }) => id
          )
        ).toEqual([invitation.id]);
        expect(
          yield* invitations.listByBusinessUnit(
            CommerceBusinessUnitId.make("company-b")
          )
        ).toEqual([]);
        expect(
          (yield* invitations.getByProviderInvitationId(invitation.id)).intent
            .companyMemberInvitationId
        ).toBe(invitation.intent.companyMemberInvitationId);
        const accepted = yield* invitations.markAccepted({
          acceptedAt: yield* DateTime.nowAsDate,
          acceptedIdentity: new AcceptedAuthIdentity({
            authUserId: AuthUserId.make("member"),
            email: invitation.intent.inviteeEmail,
            firstName: Redacted.make(PersonName.make("Member"), {
              label: "personName",
            }),
            lastName: Redacted.make(PersonName.make("Buyer"), {
              label: "personName",
            }),
          }),
          companyMemberInvitationId:
            invitation.intent.companyMemberInvitationId,
        });
        expect(accepted._tag).toBe("AcceptedInvitation");
      })
    );
  });

  it("keeps registration invitation intent and exact delivery together", async () => {
    await runtime.runPromise(
      Effect.gen(function* () {
        const registrations = yield* Registrations;
        const invitations = yield* Invitations;
        const registration = yield* registrations.createAwaitingApproval({
          details: details("invitation@example.test"),
          storeKey: StoreKey.make("us"),
        });
        const input = {
          intent: new RegistrationApprovalIntent({
            intent: "registration_approval",
            inviteeEmail: registration.details.email,
            registrationId: registration.id,
            roles: ["admin", "buyer"],
          }),
          issuedBy: reviewer,
        };
        expect(
          (yield* invitations.prepareRegistration(input)).created
        ).toBeTruthy();
        expect(
          (yield* invitations.prepareRegistration(input)).created
        ).toBeFalsy();
        yield* invitations.attachRegistrationDelivery({
          providerInvitationId: InvitationId.make("registration-delivery"),
          registrationId: registration.id,
        });
        expect(
          (yield* invitations.prepareRegistration(input)).invitation
            .providerInvitationId
        ).toBe("registration-delivery");
      })
    );
  });
});
