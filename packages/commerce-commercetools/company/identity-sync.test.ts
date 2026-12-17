import { describe, expect, it } from "@effect/vitest";
import { IdentityMembershipProjectionFailure } from "@repo/auth-contract/identity-memberships";
import { IdentityRoleUserNotFound } from "@repo/auth-contract/role-assignments";
import type { IdentityRoleAssignmentsValue } from "@repo/auth-contract/role-assignments";
import { Array as EffectArray, Order, Effect } from "effect";

import { identitySyncFailure, makeCompanyIdentitySync } from "./identity-sync";
import type {
  CompanyIdentitySyncSourceValue,
  IdentitySyncCheckpoint,
} from "./identity-sync";

const fixture = () => {
  const customers = new Map<string, string>([
    ["customer-a", "user-a"],
    ["customer-b", "user-b"],
  ]);
  const units = new Map<
    string,
    { revision: number; members: Record<string, readonly string[]> }
  >([
    [
      "unit-a",
      {
        members: { "customer-a": ["admin", "buyer"], "customer-b": ["buyer"] },
        revision: 1,
      },
    ],
    ["unit-b", { members: { "customer-a": ["buyer"] }, revision: 1 }],
  ]);
  const checkpoints = new Map<string, IdentitySyncCheckpoint>();
  const metadata = new Map<
    string,
    Readonly<Record<string, readonly string[]>>
  >();
  const deletedIdentities = new Set<string>();
  const invalidIdentities = new Set<string>();
  let unavailable = false;
  let afterWrite: (() => void) | undefined;
  const source: CompanyIdentitySyncSourceValue = {
    assignments: (userId) =>
      Effect.sync(() =>
        Object.fromEntries(
          EffectArray.sort(
            [...units],
            Order.mapInput(
              Order.String,
              (
                entry: [
                  string,
                  {
                    revision: number;
                    members: Record<string, readonly string[]>;
                  },
                ]
              ) => entry[0]
            )
          ).flatMap(([id, unit]) => {
            const roles = [...customers]
              .filter(([, user]) => user === userId)
              .flatMap(([customer]) => unit.members[customer] ?? []);
            return roles.length
              ? [[id, EffectArray.sort([...new Set(roles)], Order.String)]]
              : [];
          })
        )
      ),
    businessUnit: (id) =>
      Effect.sync(() => {
        const unit = units.get(id);
        return unit
          ? {
              customerIds: EffectArray.sort(
                Object.keys(unit.members),
                Order.String
              ),
              revision: unit.revision,
            }
          : undefined;
      }),
    checkpoint: (key) =>
      Effect.sync(() => checkpoints.get(key) ?? { ids: [], version: 0 }),
    customer: (id) =>
      Effect.sync(() =>
        customers.has(id) ? { authUserId: customers.get(id) } : undefined
      ),
    saveCheckpoint: (key, previous, ids) =>
      Effect.gen(function* () {
        if ((checkpoints.get(key)?.version ?? 0) !== previous.version) {
          return yield* identitySyncFailure("checkpoint.conflict");
        }
        const next = { ids: [...ids], version: previous.version + 1 };
        checkpoints.set(key, next);
        return next;
      }),
  };
  const identities: IdentityRoleAssignmentsValue = {
    replace: (input) =>
      Effect.gen(function* () {
        if (deletedIdentities.has(input.authUserId)) {
          return yield* new IdentityRoleUserNotFound();
        }
        if (invalidIdentities.has(input.authUserId)) {
          return yield* Effect.die(new Error("Identity metadata is full."));
        }
        if (unavailable) {
          return yield* new IdentityMembershipProjectionFailure({
            cause: new Error("write unavailable"),
            message: "unavailable",
            operation: "project",
            reason: "unavailable",
          });
        }
        metadata.set(input.authUserId, input.assignments);
        afterWrite?.();
        afterWrite = undefined;
      }),
    set: () => Effect.void,
  };
  return {
    checkpoints,
    customers,
    deletedIdentities,
    invalidIdentities,
    metadata,
    setAfterWrite: (run: () => void) => {
      afterWrite = run;
    },
    setUnavailable: (value: boolean) => {
      unavailable = value;
    },
    sync: makeCompanyIdentitySync(source, identities),
    units,
  };
};

describe("Company identity synchronization", () => {
  it.effect(
    "projects all current Business Units and replaces changed role assignments",
    () =>
      Effect.gen(function* () {
        const f = fixture();
        yield* f.sync.syncBusinessUnit("unit-a");
        expect(f.metadata.get("user-a")).toEqual({
          "unit-a": ["admin", "buyer"],
          "unit-b": ["buyer"],
        });
        f.units.set("unit-a", {
          members: { "customer-a": ["buyer"], "customer-b": ["admin"] },
          revision: 2,
        });
        yield* f.sync.syncBusinessUnit("unit-a");
        expect(f.metadata.get("user-a")).toEqual({
          "unit-a": ["buyer"],
          "unit-b": ["buyer"],
        });
        expect(f.metadata.get("user-b")).toEqual({ "unit-a": ["admin"] });
      })
  );
  it.effect("reconciles members removed by a bulk roster replacement", () =>
    Effect.gen(function* () {
      const f = fixture();
      yield* f.sync.syncBusinessUnit("unit-a");
      f.units.set("unit-a", {
        members: { "customer-b": ["buyer"] },
        revision: 2,
      });
      yield* f.sync.syncBusinessUnit("unit-a");
      expect(f.metadata.get("user-a")).toEqual({ "unit-b": ["buyer"] });
      expect(f.checkpoints.get("business-unit-unit-a")?.ids).toEqual([
        "customer-b",
      ]);
    })
  );
  it.effect(
    "uses removal message identities even before a BU checkpoint exists",
    () =>
      Effect.gen(function* () {
        const f = fixture();
        f.units.delete("unit-a");
        yield* f.sync.syncBusinessUnit("unit-a", ["customer-a"]);
        expect(f.metadata.get("user-a")).toEqual({ "unit-b": ["buyer"] });
      })
  );
  it.effect("clears deleted customer access and preserves other users", () =>
    Effect.gen(function* () {
      const f = fixture();
      yield* f.sync.syncBusinessUnit("unit-a");
      f.customers.delete("customer-a");
      yield* f.sync.syncCustomer("customer-a");
      expect(f.metadata.get("user-a")).toEqual({});
      expect(f.metadata.get("user-b")).toEqual({ "unit-a": ["buyer"] });
    })
  );
  it.effect("clears the previous identity when a customer is relinked", () =>
    Effect.gen(function* () {
      const f = fixture();
      yield* f.sync.syncCustomer("customer-a");
      f.customers.set("customer-a", "user-new");
      yield* f.sync.syncCustomer("customer-a");
      expect(f.metadata.get("user-a")).toEqual({});
      expect(f.metadata.get("user-new")).toEqual({
        "unit-a": ["admin", "buyer"],
        "unit-b": ["buyer"],
      });
    })
  );
  it.effect("relinks a customer whose previous auth account was deleted", () =>
    Effect.gen(function* () {
      const f = fixture();
      yield* f.sync.syncCustomer("customer-a");
      f.deletedIdentities.add("user-a");
      f.customers.set("customer-a", "user-new");
      yield* f.sync.syncCustomer("customer-a");
      expect(f.metadata.get("user-new")).toEqual({
        "unit-a": ["admin", "buyer"],
        "unit-b": ["buyer"],
      });
      expect(f.checkpoints.get("customer-customer-a")?.ids).toEqual([
        "user-new",
      ]);
    })
  );
  it.effect(
    "reconciles other members when one identity cannot be written",
    () =>
      Effect.gen(function* () {
        const f = fixture();
        yield* f.sync.syncBusinessUnit("unit-a");
        f.invalidIdentities.add("user-a");
        f.units.set("unit-a", { members: {}, revision: 2 });
        const failure = yield* f.sync
          .syncBusinessUnit("unit-a")
          .pipe(Effect.flip);
        expect(failure.operation).toBe("company.identities.member");
        expect(f.metadata.get("user-b")).toEqual({});
        f.invalidIdentities.delete("user-a");
        yield* f.sync.syncBusinessUnit("unit-a");
        expect(f.metadata.get("user-a")).toEqual({ "unit-b": ["buyer"] });
      })
  );
  it.effect("rereads changed source state after a metadata write", () =>
    Effect.gen(function* () {
      const f = fixture();
      f.setAfterWrite(() => {
        f.units.set("unit-a", {
          members: { "customer-a": ["buyer"] },
          revision: 2,
        });
      });
      yield* f.sync.syncCustomer("customer-a");
      expect(f.metadata.get("user-a")).toEqual({
        "unit-a": ["buyer"],
        "unit-b": ["buyer"],
      });
    })
  );
  it.effect(
    "retains removed identities through a failed write and reconciles them on retry",
    () =>
      Effect.gen(function* () {
        const f = fixture();
        yield* f.sync.syncBusinessUnit("unit-a");
        f.units.set("unit-a", { members: {}, revision: 2 });
        f.setUnavailable(true);
        const failure = yield* f.sync
          .syncBusinessUnit("unit-a")
          .pipe(Effect.flip);
        expect(failure.operation).toBe("company.identities.write");
        expect(f.checkpoints.get("business-unit-unit-a")?.ids).toContain(
          "customer-a"
        );
        f.setUnavailable(false);
        yield* f.sync.syncBusinessUnit("unit-a");
        expect(f.metadata.get("user-a")).toEqual({ "unit-b": ["buyer"] });
        expect(f.metadata.get("user-b")).toEqual({});
        expect(f.checkpoints.get("business-unit-unit-a")?.ids).toEqual([]);
      })
  );
});
