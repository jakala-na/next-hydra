import { PermissionGrantInput } from "@repo/auth-contract/permission-grant-input";
import { readJsonInputs } from "@repo/cli-core/json-migrations";
import {
  loadCustomerProvisioningInputs,
  validateCustomerProvisioningInputs,
} from "@repo/commerce-core/provisioning/inputs";
import type { CustomerProvisioningInputs } from "@repo/commerce-core/provisioning/inputs";
import { Effect, Path, Schema } from "effect";

import { companyPermissions } from "../permissions";
import {
  BusinessUnitSourceInput,
  BusinessUnitMembershipSourceInput,
} from "./source-inputs";

export interface BusinessUnitProvisioningInputs extends CustomerProvisioningInputs {
  readonly businessUnits: readonly BusinessUnitSourceInput[];
  readonly memberships: readonly BusinessUnitMembershipSourceInput[];
  readonly permissionGrants: readonly PermissionGrantInput[];
}

export class BusinessUnitProvisioningInputInvalid extends Schema.TaggedError<BusinessUnitProvisioningInputInvalid>()(
  "BusinessUnitProvisioningInputInvalid",
  {
    message: Schema.String,
  }
) {}
const invalid = (message: string) =>
  new BusinessUnitProvisioningInputInvalid({ message });
const byKey = <A extends { readonly key: string }>(
  items: readonly A[],
  name: string
) =>
  Effect.gen(function* () {
    const index = new Map<string, A>();
    for (const item of items) {
      if (index.has(item.key)) {
        return yield* invalid(`Duplicate ${name} key: ${item.key}`);
      }
      index.set(item.key, item);
    }
    return index;
  });

/** Check the complete file set before any provider destination is allowed to run. */
export const validateBusinessUnitProvisioningInputs = (
  inputs: BusinessUnitProvisioningInputs,
  availableStoreKeys: readonly string[],
  permissions: readonly string[] = companyPermissions
) =>
  Effect.gen(function* () {
    yield* validateCustomerProvisioningInputs(inputs);
    const users = new Set<string>(inputs.authUsers.map(({ key }) => key));
    const customers = new Set<string>(inputs.customers.map(({ key }) => key));
    const units = yield* byKey(inputs.businessUnits, "Business Unit");
    yield* byKey(inputs.permissionGrants, "Permission Grant");
    const stores = new Set(availableStoreKeys);
    const children = new Map<string, BusinessUnitSourceInput[]>();
    const queue: BusinessUnitSourceInput[] = [];
    for (const unit of units.values()) {
      if (unit.storeKeys.some((key) => !stores.has(key))) {
        return yield* invalid(`Unknown Store for Business Unit: ${unit.key}`);
      }
      if (unit.parentKey) {
        if (!units.has(unit.parentKey)) {
          return yield* invalid(
            `Unknown parent Business Unit: ${unit.parentKey}`
          );
        }
        children.set(unit.parentKey, [
          ...(children.get(unit.parentKey) ?? []),
          unit,
        ]);
      } else {
        queue.push(unit);
      }
    }
    const ordered: BusinessUnitSourceInput[] = [];
    for (const unit of queue) {
      ordered.push(unit);
      queue.push(...(children.get(unit.key) ?? []));
    }
    if (ordered.length !== units.size) {
      return yield* invalid("Business Unit hierarchy contains a cycle.");
    }
    const memberships = new Set<string>();
    for (const membership of inputs.memberships) {
      const identity = JSON.stringify([
        membership.businessUnitKey,
        membership.customerKey,
      ]);
      if (
        memberships.has(identity) ||
        !units.has(membership.businessUnitKey) ||
        !customers.has(membership.customerKey)
      ) {
        return yield* invalid(
          "Duplicate membership or unknown Customer/Business Unit reference."
        );
      }
      memberships.add(identity);
    }
    const linkedCustomers = new Map<string, string>(
      inputs.identityLinks.map((link) => [link.authUserKey, link.customerKey])
    );
    const grants = new Set<string>();
    const allowed = new Set(permissions);
    for (const grant of inputs.permissionGrants) {
      const identity = JSON.stringify([
        grant.authUserKey,
        grant.scope.type,
        grant.scope.key,
      ]);
      const customer = linkedCustomers.get(grant.authUserKey);
      if (
        !users.has(grant.authUserKey) ||
        grant.scope.type !== "business-unit" ||
        !units.has(grant.scope.key) ||
        grants.has(identity) ||
        grant.permissions.some((permission) => !allowed.has(permission)) ||
        !customer ||
        !memberships.has(JSON.stringify([grant.scope.key, customer]))
      ) {
        return yield* invalid(
          "Permission Grants must reference unique storefront Business Unit scopes and declared permissions."
        );
      }
      grants.add(identity);
    }
    return { ...inputs, businessUnits: ordered };
  });

export const loadBusinessUnitProvisioningInputs = (
  directory: string,
  availableStoreKeys: readonly string[],
  permissions: readonly string[] = companyPermissions
) =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const input = yield* Effect.all(
      {
        businessUnits: readJsonInputs(
          BusinessUnitSourceInput,
          path.join(directory, "business-units.json")
        ),
        customerInputs: loadCustomerProvisioningInputs(directory),
        memberships: readJsonInputs(
          BusinessUnitMembershipSourceInput,
          path.join(directory, "business-unit-memberships.json")
        ),
        permissionGrants: readJsonInputs(
          PermissionGrantInput,
          path.join(directory, "storefront-permission-grants.json")
        ),
      },
      { concurrency: "unbounded" }
    );
    return yield* validateBusinessUnitProvisioningInputs(
      {
        ...input.customerInputs,
        businessUnits: input.businessUnits,
        memberships: input.memberships,
        permissionGrants: input.permissionGrants,
      },
      availableStoreKeys,
      permissions
    );
  });
