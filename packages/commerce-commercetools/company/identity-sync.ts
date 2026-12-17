import { AuthUserId } from "@repo/auth-contract/access-token";
import { IdentityRoleAssignments } from "@repo/auth-contract/role-assignments";
import type { IdentityRoleAssignmentsValue } from "@repo/auth-contract/role-assignments";
import {
  Array as EffectArray,
  Order,
  Context,
  Effect,
  Layer,
  Schema,
} from "effect";

export class CompanyIdentitySyncFailure extends Schema.TaggedError<CompanyIdentitySyncFailure>()(
  "CompanyIdentitySyncFailure",
  {
    message: Schema.String,
    operation: Schema.String,
  }
) {}

export interface IdentitySyncCheckpoint {
  readonly version: number;
  readonly ids: readonly string[];
}

/** Native reads and optimistic checkpoints. No identity lookup uses email. */
export interface CompanyIdentitySyncSourceValue {
  readonly customer: (
    id: string
  ) => Effect.Effect<
    { readonly authUserId?: string } | undefined,
    CompanyIdentitySyncFailure
  >;
  readonly businessUnit: (
    id: string
  ) => Effect.Effect<
    | { readonly revision: number; readonly customerIds: readonly string[] }
    | undefined,
    CompanyIdentitySyncFailure
  >;
  readonly assignments: (
    authUserId: string
  ) => Effect.Effect<
    Readonly<Record<string, readonly string[]>>,
    CompanyIdentitySyncFailure
  >;
  readonly checkpoint: (
    key: string
  ) => Effect.Effect<IdentitySyncCheckpoint, CompanyIdentitySyncFailure>;
  readonly saveCheckpoint: (
    key: string,
    previous: IdentitySyncCheckpoint,
    ids: readonly string[]
  ) => Effect.Effect<IdentitySyncCheckpoint, CompanyIdentitySyncFailure>;
}

export const identitySyncFailure = (
  operation: string,
  message = "Company identity synchronization did not complete."
) => new CompanyIdentitySyncFailure({ message, operation });

export interface CompanyIdentitySyncValue {
  readonly syncUser: (
    authUserId: string
  ) => Effect.Effect<void, CompanyIdentitySyncFailure>;
  readonly syncCustomer: (
    id: string,
    previousAuthUserId?: string
  ) => Effect.Effect<void, CompanyIdentitySyncFailure>;
  readonly syncBusinessUnit: (
    id: string,
    removedCustomerIds?: readonly string[]
  ) => Effect.Effect<void, CompanyIdentitySyncFailure>;
}

/** Replayed events reread current state. Checkpoints retain removed identities until their metadata is reconciled. */
export const makeCompanyIdentitySync = (
  source: CompanyIdentitySyncSourceValue,
  identities: IdentityRoleAssignmentsValue
): CompanyIdentitySyncValue => {
  const refreshUser = (
    authUserId: string,
    attempts = 3
  ): Effect.Effect<void, CompanyIdentitySyncFailure> =>
    Effect.gen(function* () {
      const assignments = yield* source.assignments(authUserId);
      yield* identities
        .replace({
          assignments,
          authUserId: AuthUserId.make(authUserId),
          scopeType: "business-unit",
        })
        .pipe(
          Effect.catchTag("IdentityRoleUserNotFound", (error) =>
            Object.keys(assignments).length === 0
              ? Effect.void
              : Effect.fail(error)
          ),
          Effect.mapError(() => identitySyncFailure("company.identities.write"))
        );
      const current = yield* source.assignments(authUserId);
      if (JSON.stringify(current) !== JSON.stringify(assignments)) {
        if (attempts <= 1) {
          return yield* identitySyncFailure("company.identities.changed");
        }
        yield* refreshUser(authUserId, attempts - 1);
      }
    });
  const reconcile = (
    ids: readonly string[],
    sync: (id: string) => Effect.Effect<void, CompanyIdentitySyncFailure>
  ) =>
    Effect.gen(function* () {
      const [, failures] = yield* Effect.partition(ids, (id) =>
        sync(id).pipe(
          Effect.catchDefect(() =>
            Effect.fail(identitySyncFailure("company.identities.member"))
          ),
          Effect.tapError((error) =>
            Effect.logWarning("Company identity reconciliation failed").pipe(
              Effect.annotateLogs({ id, operation: error.operation })
            )
          )
        )
      );
      const [failure] = failures;
      if (failure) {
        return yield* failure;
      }
    });
  const syncCustomer = (id: string, previousAuthUserId?: string) =>
    Effect.gen(function* () {
      const key = `customer-${id}`;
      const previous = yield* source.checkpoint(key);
      const customer = yield* source.customer(id);
      const current = customer?.authUserId ? [customer.authUserId] : [];
      const affected = EffectArray.sort(
        [
          ...new Set([
            ...previous.ids,
            ...current,
            ...(previousAuthUserId ? [previousAuthUserId] : []),
          ]),
        ],
        Order.String
      );
      if (affected.length === 0) {
        return;
      }
      const pending = yield* source.saveCheckpoint(key, previous, affected);
      yield* reconcile(affected, refreshUser);
      const latest = yield* source.customer(id);
      if (latest?.authUserId !== customer?.authUserId) {
        return yield* identitySyncFailure("company.identities.customerChanged");
      }
      yield* source.saveCheckpoint(key, pending, current);
    });
  const syncBusinessUnit = (
    id: string,
    removedCustomerIds: readonly string[] = []
  ) =>
    Effect.gen(function* () {
      const key = `business-unit-${id}`;
      const previous = yield* source.checkpoint(key);
      const unit = yield* source.businessUnit(id);
      const current = unit?.customerIds ?? [];
      const affected = EffectArray.sort(
        [...new Set([...previous.ids, ...current, ...removedCustomerIds])],
        Order.String
      );
      const pending = yield* source.saveCheckpoint(key, previous, affected);
      yield* reconcile(affected, syncCustomer);
      const latest = yield* source.businessUnit(id);
      if (latest?.revision !== unit?.revision) {
        return yield* identitySyncFailure("company.identities.unitChanged");
      }
      yield* source.saveCheckpoint(key, pending, current);
    });
  return { syncBusinessUnit, syncCustomer, syncUser: refreshUser };
};

export class CompanyIdentitySyncSource extends Context.Service<
  CompanyIdentitySyncSource,
  CompanyIdentitySyncSourceValue
>()("@repo/commerce-commercetools/CompanyIdentitySyncSource") {}
export class CompanyIdentitySync extends Context.Service<
  CompanyIdentitySync,
  CompanyIdentitySyncValue
>()("@repo/commerce-commercetools/CompanyIdentitySync") {}
export const companyIdentitySyncLayer = Layer.effect(
  CompanyIdentitySync,
  Effect.gen(function* () {
    return makeCompanyIdentitySync(
      yield* CompanyIdentitySyncSource,
      yield* IdentityRoleAssignments
    );
  })
);
