import { CompanyPurchasingPolicy } from "@repo/commerce-core/domain/company-purchasing-policy";
import { Database } from "@repo/db";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  ilike,
  lt,
  or,
  sql,
  EffectDrizzleQueryError,
} from "@repo/db/orm";
import { StoreConflict, StoreError, StoreVersion } from "@repo/versioned-store";
import type { Versioned } from "@repo/versioned-store";
import { Effect, Layer, Option, Redacted, Schema } from "effect";
import { SqlError } from "effect/sql/SqlError";

import { ApprovedDecision, RejectedDecision } from "../domain/approval";
import { Registration } from "../domain/registration";
import {
  DuplicateRegistrationEmail,
  RegistrationIntakeValidationError,
} from "../domain/registration-intake-validation";
import {
  RegistrationQueryFailure,
  RegistrationNotFoundByInvitationId,
  normalizeRegistrationQuerySort,
  parseRegistrationQueryCursor,
  encodeRegistrationQueryCursor,
  registrationQueryCursorFromRecord,
} from "../services/registration-queries";
import type {
  RegistrationQueryOperations,
  RegistrationQueryRecord,
} from "../services/registration-queries";
import {
  RegistrationPersistenceFailure,
  registrationOperations,
  Registrations,
} from "../services/registrations";
import { registrations as table } from "./schema";

type Row = typeof table.$inferSelect;
const codec = Schema.toCodecJson(Registration);
const normalizeEmail = (email: string) => email.trim().toLowerCase();
const tags = {
  approval_processing: "ApprovalProcessingRegistration",
  approved: "ApprovedRegistration",
  awaiting_approval: "AwaitingApprovalRegistration",
  rejected: "RejectedRegistration",
} as const;

const encode = (registration: Registration) => {
  const { details } = registration;
  return {
    additionalStreetInfo:
      details.address.additionalStreetInfo === undefined
        ? null
        : Redacted.value(details.address.additionalStreetInfo),
    city: Redacted.value(details.address.city),
    companyName: details.companyName,
    companyPhone:
      details.companyPhone === undefined
        ? null
        : Redacted.value(details.companyPhone),
    contactFirstName: Redacted.value(details.contactFirstName),
    contactLastName: Redacted.value(details.contactLastName),
    country: details.address.country,
    createdAt: registration.createdAt,
    decision:
      "decision" in registration
        ? Schema.encodeSync(
            Schema.toCodecJson(
              registration.decision.decision === "approved"
                ? ApprovedDecision
                : RejectedDecision
            )
          )(registration.decision)
        : null,
    email: Redacted.value(details.email),
    emailNormalized: normalizeEmail(Redacted.value(details.email)),
    id: registration.id,
    invitationId:
      registration._tag === "ApprovedRegistration"
        ? (registration.invitationId ?? null)
        : null,
    onboarding:
      registration._tag === "ApprovedRegistration"
        ? registration.onboarding
        : null,
    postalCode: Redacted.value(details.address.postalCode),
    region:
      details.address.region === undefined
        ? null
        : Redacted.value(details.address.region),
    requestedDecision:
      registration._tag === "ApprovalProcessingRegistration"
        ? registration.requestedDecision
        : null,
    requestedPurchasingPolicy:
      registration._tag === "ApprovalProcessingRegistration" &&
      registration.requestedPurchasingPolicy !== undefined
        ? Schema.encodeSync(Schema.toCodecJson(CompanyPurchasingPolicy))(
            registration.requestedPurchasingPolicy
          )
        : null,
    revision: crypto.randomUUID(),
    status: registration.status,
    storeKey: registration.storeKey,
    streetName: Redacted.value(details.address.streetName),
    submittedByAuthUserId: registration.submittedByAuthUserId ?? null,
    updatedAt: registration.updatedAt,
    vatId: details.vatId === undefined ? null : Redacted.value(details.vatId),
  };
};
const decode = (row: Row) =>
  Schema.decodeUnknownEffect(codec)({
    _tag: tags[row.status],
    createdAt: row.createdAt.toISOString(),
    decision: row.decision ?? null,
    details: {
      address: {
        additionalStreetInfo: row.additionalStreetInfo ?? null,
        city: row.city,
        country: row.country,
        postalCode: row.postalCode,
        region: row.region ?? null,
        streetName: row.streetName,
      },
      companyName: row.companyName,
      companyPhone: row.companyPhone ?? null,
      contactFirstName: row.contactFirstName,
      contactLastName: row.contactLastName,
      email: row.email,
      vatId: row.vatId ?? null,
    },
    id: row.id,
    invitationId: row.invitationId ?? null,
    onboarding: row.onboarding ?? null,
    requestedDecision: row.requestedDecision ?? null,
    requestedPurchasingPolicy: row.requestedPurchasingPolicy ?? null,
    status: row.status,
    storeKey: row.storeKey,
    submittedByAuthUserId: row.submittedByAuthUserId ?? null,
    updatedAt: row.updatedAt.toISOString(),
  });
const queryFailure =
  (operation: "list" | "findByInvitationId") => (cause: unknown) =>
    new RegistrationQueryFailure({
      cause,
      message: `Registration ${operation} failed`,
      operation,
      reason:
        cause instanceof Schema.SchemaError ? "invalidData" : "unavailable",
    });
const storeFailure =
  (key: string, operation: StoreError["operation"]) => (cause: unknown) =>
    new StoreError({
      cause,
      key,
      message: `Registration ${operation} failed`,
      operation,
      reason:
        cause instanceof Schema.SchemaError ? "invalidData" : "unavailable",
    });
const conflict = (id: string, operation: StoreConflict["operation"]) =>
  new StoreConflict({
    key: id,
    message: "Registration was modified concurrently",
    operation,
  });
const record = (
  row: Row,
  registration: Registration
): RegistrationQueryRecord => ({
  createdAt: row.createdAt,
  id: row.id,
  lastModifiedAt: row.updatedAt,
  registration,
});

const isSerializationFailure = (cause: unknown): boolean => {
  if (
    Schema.is(RegistrationPersistenceFailure)(cause) ||
    Schema.is(StoreError)(cause) ||
    Schema.is(EffectDrizzleQueryError)(cause)
  ) {
    return isSerializationFailure(cause.cause);
  }
  return (
    Schema.is(SqlError)(cause) && cause.reason._tag === "SerializationError"
  );
};

export const registrationsPostgresLayer = Layer.effect(
  Registrations,
  Effect.gen(function* () {
    const db = yield* Database;
    const queryOperations: RegistrationQueryOperations = {
      findByInvitationId: Effect.fn("PostgresRegistrations.findByInvitationId")(
        function* (invitationId) {
          const rows = yield* db
            .select()
            .from(table)
            .where(eq(table.invitationId, invitationId))
            .limit(1)
            .pipe(Effect.mapError(queryFailure("findByInvitationId")));
          if (!rows[0]) {
            return yield* new RegistrationNotFoundByInvitationId({
              invitationId,
              message: "Registration invitation was not found",
            });
          }
          const registration = yield* decode(rows[0]).pipe(
            Effect.mapError(queryFailure("findByInvitationId"))
          );
          if (registration._tag !== "ApprovedRegistration") {
            return yield* Effect.die(
              new Error("Invitation belongs to an unapproved registration")
            );
          }
          return registration;
        }
      ),
      hasBlockingEmail: Effect.fn("PostgresRegistrations.hasBlockingEmail")(
        function* (email, identity) {
          const blocking = and(
            or(
              eq(table.status, "awaiting_approval"),
              eq(table.status, "approval_processing"),
              and(
                eq(table.status, "approved"),
                sql`${table.onboarding}->>'status' in ('invited', 'accepted')`
              )
            ),
            or(
              eq(table.emailNormalized, normalizeEmail(Redacted.value(email))),
              identity
                ? and(
                    eq(table.submittedByAuthUserId, identity),
                    or(
                      eq(table.status, "awaiting_approval"),
                      eq(table.status, "approval_processing")
                    )
                  )
                : undefined
            ),
            identity
              ? sql`not (${table.status} = 'approved' and ${table.onboarding}->>'status' = 'accepted' and coalesce(${table.onboarding}->>'acceptedAuthUserId', '') = ${identity})`
              : undefined
          );
          const rows = yield* db
            .select({ id: table.id })
            .from(table)
            .where(blocking)
            .limit(1)
            .pipe(Effect.mapError(queryFailure("list")));
          return rows.length > 0;
        }
      ),
      list: Effect.fn("PostgresRegistrations.list")(function* (input) {
        const sort = normalizeRegistrationQuerySort(input.sort);
        const cursor = yield* parseRegistrationQueryCursor(input.cursor, sort);
        const limit = Math.min(100, Math.max(1, Math.trunc(input.limit ?? 20)));
        const column =
          sort.field === "createdAt" ? table.createdAt : table.updatedAt;
        const compare = sort.direction === "asc" ? gt : lt;
        const order = sort.direction === "asc" ? asc : desc;
        const term = input.search?.trim();
        const pattern = term
          ? `%${term.replaceAll(/[\\%_]/gu, "\\$&")}%`
          : undefined;
        const rows = yield* db
          .select()
          .from(table)
          .where(
            and(
              input.status ? eq(table.status, input.status) : undefined,
              pattern
                ? or(
                    ...[
                      table.companyName,
                      table.contactFirstName,
                      table.contactLastName,
                      table.email,
                      table.vatId,
                    ].map((c) => ilike(c, pattern))
                  )
                : undefined,
              cursor
                ? or(
                    compare(column, new Date(cursor.sort.value)),
                    and(
                      eq(column, new Date(cursor.sort.value)),
                      compare(table.id, cursor.id)
                    )
                  )
                : undefined
            )
          )
          .orderBy(order(column), order(table.id))
          .limit(limit + 1)
          .pipe(Effect.mapError(queryFailure("list")));
        const items = yield* Effect.forEach(rows.slice(0, limit), (row) =>
          decode(row).pipe(
            Effect.map((registration) => record(row, registration)),
            Effect.mapError(queryFailure("list"))
          )
        );
        const last = items.at(-1);
        return rows.length > limit && last
          ? {
              items,
              nextCursor: encodeRegistrationQueryCursor(
                registrationQueryCursorFromRecord(last, sort)
              ),
            }
          : { items };
      }),
    };
    const base = registrationOperations(
      {
        get: (id) =>
          db
            .select()
            .from(table)
            .where(eq(table.id, id))
            .limit(1)
            .pipe(
              Effect.flatMap(([row]) =>
                row
                  ? decode(row).pipe(
                      Effect.map((value) =>
                        Option.some({
                          value,
                          version: StoreVersion.make(row.revision),
                        })
                      )
                    )
                  : Effect.succeed(Option.none())
              ),
              Effect.mapError(storeFailure(id, "read"))
            ),
        insert: (registration) =>
          db
            .insert(table)
            .values(encode(registration))
            .onConflictDoNothing({ target: table.id })
            .returning({ id: table.id })
            .pipe(
              Effect.mapError(storeFailure(registration.id, "insert")),
              Effect.flatMap((rows) =>
                rows.length
                  ? Effect.void
                  : Effect.fail(conflict(registration.id, "insert"))
              )
            ),
        remove: (current: Versioned<Registration>) =>
          db
            .delete(table)
            .where(
              and(
                eq(table.id, current.value.id),
                eq(table.revision, current.version)
              )
            )
            .returning({ id: table.id })
            .pipe(
              Effect.mapError(storeFailure(current.value.id, "remove")),
              Effect.flatMap((rows) =>
                rows.length
                  ? Effect.void
                  : Effect.fail(conflict(current.value.id, "remove"))
              )
            ),
        update: (current, next) =>
          db
            .update(table)
            .set(encode(next))
            .where(
              and(eq(table.id, next.id), eq(table.revision, current.version))
            )
            .returning({ id: table.id })
            .pipe(
              Effect.mapError(storeFailure(next.id, "update")),
              Effect.flatMap((rows) =>
                rows.length
                  ? Effect.void
                  : Effect.fail(conflict(next.id, "update"))
              )
            ),
      },
      queryOperations
    );
    return {
      ...base,
      createAwaitingApproval: (input) =>
        db
          .transaction(
            () =>
              Effect.gen(function* () {
                // Effect SQL scopes this client's queries to the current transaction.
                if (
                  yield* base.hasBlockingEmail(
                    input.details.email,
                    input.submittedByAuthUserId
                  )
                ) {
                  return yield* new RegistrationIntakeValidationError({
                    message: "Registration has field validation errors",
                    reasons: [
                      new DuplicateRegistrationEmail({
                        code: "duplicateEmail",
                        path: "email",
                      }),
                    ],
                  });
                }
                return yield* base.createAwaitingApproval(input);
              }),
            { isolationLevel: "serializable" }
          )
          .pipe(
            Effect.retry({ times: 2, while: isSerializationFailure }),
            Effect.mapError((cause) =>
              cause instanceof RegistrationIntakeValidationError ||
              cause instanceof RegistrationPersistenceFailure
                ? cause
                : new RegistrationPersistenceFailure({
                    cause,
                    message: "Registration submission could not be committed",
                    operation: "create",
                    reason:
                      cause instanceof Schema.SchemaError
                        ? "invalidData"
                        : "unavailable",
                  })
            )
          ),
    };
  })
);
