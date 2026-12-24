import { Database } from "@repo/db";
import { and, eq } from "@repo/db/orm";
import { StoreConflict, StoreError, StoreVersion } from "@repo/versioned-store";
import { Effect, Layer, Option, Redacted, Schema } from "effect";

import { Actor } from "../domain/actors";
import { AcceptedAuthIdentity } from "../domain/identity";
import { RegistrationInvitationRequest } from "../domain/invitation-request";
import {
  CompanyMemberInvitation,
  CompanyMemberIntent,
  CompanyMemberProvisionedMembership,
} from "../domain/invitations";
import {
  Invitations,
  invitationOperations,
} from "../services/company-invitations";
import { invitations as table } from "./schema";

type Row = typeof table.$inferSelect;
const codec = Schema.toCodecJson(CompanyMemberInvitation);
const requestCodec = Schema.toCodecJson(RegistrationInvitationRequest);
const encodeJson = <A>(schema: Schema.Codec<A, unknown>, value: A) =>
  Schema.encodeSync(Schema.toCodecJson(schema))(value);

const memberRow = (invitation: CompanyMemberInvitation) => ({
  acceptInvitationUrl:
    invitation._tag === "PendingInvitation"
      ? (invitation.acceptInvitationUrl ?? null)
      : null,
  acceptedAt:
    invitation._tag === "AcceptedInvitation" ? invitation.acceptedAt : null,
  acceptedBy:
    invitation._tag === "AcceptedInvitation"
      ? encodeJson(AcceptedAuthIdentity, invitation.acceptedBy)
      : null,
  businessUnitId: invitation.intent.businessUnitId,
  createdAt: invitation.createdAt,
  emailNormalized: Redacted.value(invitation.intent.inviteeEmail)
    .trim()
    .toLowerCase(),
  expiredAt:
    invitation._tag === "ExpiredInvitation" ? invitation.expiredAt : null,
  expiresAt: invitation.expiresAt,
  id: invitation.intent.companyMemberInvitationId,
  intent: encodeJson(CompanyMemberIntent, invitation.intent),
  issuedBy: encodeJson(Actor, invitation.issuedBy),
  providerInvitationId: invitation.id,
  provisionedMembership:
    invitation._tag === "AcceptedInvitation" &&
    invitation.provisionedMembership !== undefined
      ? encodeJson(
          CompanyMemberProvisionedMembership,
          invitation.provisionedMembership
        )
      : null,
  purpose: "company_member" as const,
  registrationId: null,
  replacementInvitationId:
    "replacementCompanyMemberInvitationId" in invitation
      ? (invitation.replacementCompanyMemberInvitationId ?? null)
      : null,
  revision: crypto.randomUUID(),
  revokedAt:
    invitation._tag === "RevokedInvitation" ? invitation.revokedAt : null,
  status: invitation._tag,
});
const decodeMember = (row: Row) =>
  Schema.decodeUnknownEffect(codec)({
    _tag: row.status,
    acceptInvitationUrl: row.acceptInvitationUrl ?? null,
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
    acceptedBy: row.acceptedBy ?? null,
    createdAt: row.createdAt.toISOString(),
    expiredAt: row.expiredAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    id: row.providerInvitationId,
    intent: row.intent,
    issuedBy: row.issuedBy,
    provisionedMembership: row.provisionedMembership ?? null,
    replacementCompanyMemberInvitationId: row.replacementInvitationId ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
  }).pipe(
    Effect.map((value) => ({ value, version: StoreVersion.make(row.revision) }))
  );
const requestRow = (request: RegistrationInvitationRequest) => ({
  businessUnitId: null,
  createdAt: request.createdAt,
  emailNormalized: Redacted.value(request.intent.inviteeEmail)
    .trim()
    .toLowerCase(),
  id: `registration-${request.intent.registrationId}`,
  intent: encodeJson(
    RegistrationInvitationRequest.fields.intent,
    request.intent
  ),
  issuedBy: encodeJson(Actor, request.issuedBy),
  providerInvitationId: request.providerInvitationId ?? null,
  purpose: "registration_approval" as const,
  registrationId: request.intent.registrationId,
  revision: crypto.randomUUID(),
  status: "pending",
});
const decodeRequest = (row: Row) =>
  Schema.decodeUnknownEffect(requestCodec)({
    createdAt: row.createdAt.toISOString(),
    intent: row.intent,
    issuedBy: row.issuedBy,
    providerInvitationId: row.providerInvitationId ?? null,
  }).pipe(
    Effect.map((value) => ({ value, version: StoreVersion.make(row.revision) }))
  );
const failure =
  (key: string, operation: StoreError["operation"]) => (cause: unknown) =>
    new StoreError({
      cause,
      key,
      message: `Invitation ${operation} failed`,
      operation,
      reason:
        cause instanceof Schema.SchemaError ? "invalidData" : "unavailable",
    });
const conflict = (id: string, operation: StoreConflict["operation"]) =>
  new StoreConflict({
    key: id,
    message: "Invitation was modified concurrently",
    operation,
  });

export const invitationsPostgresLayer = Layer.effect(
  Invitations,
  Effect.gen(function* () {
    const db = yield* Database;
    return invitationOperations({
      findByProviderInvitationId: (id) =>
        db
          .select()
          .from(table)
          .where(
            and(
              eq(table.providerInvitationId, id),
              eq(table.purpose, "company_member")
            )
          )
          .pipe(
            Effect.flatMap((rows) =>
              // oxlint-disable-next-line unicorn/no-array-method-this-argument -- Effect.forEach takes the mapping function as its second argument.
              Effect.forEach(rows, (row) => decodeMember(row))
            ),
            Effect.mapError(failure(id, "read"))
          ),
      get: (id) =>
        db
          .select()
          .from(table)
          .where(and(eq(table.id, id), eq(table.purpose, "company_member")))
          .limit(1)
          .pipe(
            Effect.flatMap((rows) =>
              rows[0]
                ? decodeMember(rows[0]).pipe(Effect.map(Option.some))
                : Effect.succeed(Option.none())
            ),
            Effect.mapError(failure(id, "read"))
          ),
      getRegistration: (id) =>
        db
          .select()
          .from(table)
          .where(
            and(
              eq(table.registrationId, id),
              eq(table.purpose, "registration_approval")
            )
          )
          .limit(1)
          .pipe(
            Effect.flatMap((rows) =>
              rows[0]
                ? decodeRequest(rows[0]).pipe(Effect.map(Option.some))
                : Effect.succeed(Option.none())
            ),
            Effect.mapError(failure(id, "read"))
          ),
      insert: (invitation) =>
        db
          .insert(table)
          .values(memberRow(invitation))
          .onConflictDoNothing()
          .returning({ id: table.id })
          .pipe(
            Effect.mapError(
              failure(invitation.intent.companyMemberInvitationId, "insert")
            ),
            Effect.flatMap((rows) =>
              rows.length
                ? Effect.void
                : Effect.fail(
                    conflict(
                      invitation.intent.companyMemberInvitationId,
                      "insert"
                    )
                  )
            )
          ),
      insertRegistration: (invitation) =>
        db
          .insert(table)
          .values(requestRow(invitation))
          .onConflictDoNothing()
          .returning({ id: table.id })
          .pipe(
            Effect.mapError(
              failure(invitation.intent.registrationId, "insert")
            ),
            Effect.flatMap((rows) =>
              rows.length
                ? Effect.void
                : Effect.fail(
                    conflict(invitation.intent.registrationId, "insert")
                  )
            )
          ),
      listByBusinessUnit: (id) =>
        db
          .select()
          .from(table)
          .where(
            and(
              eq(table.businessUnitId, id),
              eq(table.purpose, "company_member")
            )
          )
          .orderBy(table.createdAt, table.id)
          .pipe(
            Effect.flatMap((rows) =>
              // oxlint-disable-next-line unicorn/no-array-method-this-argument -- Effect.forEach takes the mapping function as its second argument.
              Effect.forEach(rows, (row) => decodeMember(row))
            ),
            Effect.mapError(failure(id, "read"))
          ),
      update: (current, next) =>
        db
          .update(table)
          .set(memberRow(next))
          .where(
            and(
              eq(table.id, next.intent.companyMemberInvitationId),
              eq(table.revision, current.version)
            )
          )
          .returning({ id: table.id })
          .pipe(
            Effect.mapError(
              failure(next.intent.companyMemberInvitationId, "update")
            ),
            Effect.flatMap((rows) =>
              rows.length
                ? Effect.void
                : Effect.fail(
                    conflict(next.intent.companyMemberInvitationId, "update")
                  )
            )
          ),
      updateRegistration: (current, next) =>
        db
          .update(table)
          .set(requestRow(next))
          .where(
            and(
              eq(table.registrationId, next.intent.registrationId),
              eq(table.revision, current.version)
            )
          )
          .returning({ id: table.id })
          .pipe(
            Effect.mapError(failure(next.intent.registrationId, "update")),
            Effect.flatMap((rows) =>
              rows.length
                ? Effect.void
                : Effect.fail(conflict(next.intent.registrationId, "update"))
            )
          ),
    });
  })
);
