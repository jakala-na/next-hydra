import { AuthUserId } from "@repo/auth-contract/access-token";
import { makeJsonMigration } from "@repo/cli-core/json-migrations";
import type { ProvisioningReferences } from "@repo/cli-core/json-migrations";
import {
  CommerceBusinessUnitId,
  CommerceCustomerId,
} from "@repo/commerce-core/domain/commerce-account";
/* oxlint-disable anti-slop/no-conditional-empty-object-spread -- Schema.optionalKey fields must be omitted when absent, rather than supplied as undefined. */
import {
  completeProfileRegistry,
  loadProvisioningCatalog,
  makeCustomerProfileMigrations,
  sourceRevision,
} from "@repo/commerce-core/provisioning/pipeline";
import type {
  ProvisioningStore,
  CustomerProvisioningTargets,
  ProfilePreparation,
  ProvisioningCatalog,
} from "@repo/commerce-core/provisioning/pipeline";
import { Effect, Schema } from "effect";
import { DestinationError } from "migrate-sdk";
import type { AnySelfContainedMigrationDefinition } from "migrate-sdk";

import { BusinessUnit, BusinessUnitMembership } from "../domain/business-unit";
import type {
  BusinessUnitInput,
  BusinessUnitMembershipInput,
} from "../domain/business-unit";
import { loadBusinessUnitProvisioningInputs } from "./inputs";
import {
  BusinessUnitSourceInput,
  BusinessUnitMembershipSourceInput,
} from "./source-inputs";

export interface BusinessUnitProvisioningTargets extends CustomerProvisioningTargets {
  readonly upsertUnit: (
    input: BusinessUnitInput
  ) => Effect.Effect<BusinessUnit, DestinationError>;
  readonly addMembership: (
    input: BusinessUnitMembershipInput,
    roles: BusinessUnitMembershipSourceInput["roles"]
  ) => Effect.Effect<BusinessUnitMembership, DestinationError>;
  readonly applyCompanyCatalogs: (
    catalog: ProvisioningCatalog,
    locations: ReadonlyMap<string, string>
  ) => Effect.Effect<void, DestinationError>;
}
export const prepareBusinessUnitProfile = (
  options: ProfilePreparation,
  targets: BusinessUnitProvisioningTargets,
  bindingsRevision: string
) =>
  Effect.gen(function* () {
    const catalog = yield* loadProvisioningCatalog(options.directory);
    if (!catalog.selling || catalog.plans.length === 0) {
      return yield* new DestinationError({
        message:
          "B2B setup requires selling and company catalog assignment files.",
      });
    }
    const { selling } = catalog;
    const inputs = yield* loadBusinessUnitProvisioningInputs(
      options.directory,
      catalog.selling.stores.map(({ storeKey }) => storeKey)
    );
    const authUsersByCustomer = new Map(
      inputs.identityLinks.map(({ authUserKey, customerKey }) => [
        customerKey,
        authUserKey,
      ])
    );
    const units = new Map<string, BusinessUnitSourceInput>(
      inputs.businessUnits.map((unit) => [unit.key, unit])
    );
    for (const plan of catalog.plans) {
      if (
        !units
          .get(plan.assignment.businessUnitKey)
          ?.storeKeys.some((key) => key === plan.assignment.storeKey)
      ) {
        return yield* new DestinationError({
          message:
            "Catalog assignment references an unknown Business Unit or a Store not assigned to it.",
        });
      }
    }
    const assigned = new Set(
      catalog.plans.map(({ assignment }) =>
        JSON.stringify([assignment.businessUnitKey, assignment.storeKey])
      )
    );
    // A provider must never fall back to unrelated company pricing for an enabled Store.
    for (const unit of inputs.businessUnits) {
      for (const store of unit.storeKeys) {
        if (!assigned.has(JSON.stringify([unit.key, store]))) {
          return yield* new DestinationError({
            message: `Business Unit ${unit.key} needs an explicit catalog assignment for Store ${store}.`,
          });
        }
      }
    }
    const revision = sourceRevision([inputs, catalog, bindingsRevision]);
    return {
      build: (store: ProvisioningStore) =>
        Effect.gen(function* () {
          const common = yield* makeCustomerProfileMigrations(
            inputs,
            targets,
            options.auth,
            store,
            revision
          );
          const definitions: AnySelfContainedMigrationDefinition[] = [
            ...common.definitions,
            ...targets.catalogDefinitions(catalog, store),
          ];
          const unitDefinitions = new Map<
            string,
            AnySelfContainedMigrationDefinition
          >();
          for (const item of inputs.businessUnits) {
            const parent = item.parentKey
              ? unitDefinitions.get(item.parentKey)
              : undefined;
            if (item.parentKey && !parent) {
              return yield* new DestinationError({
                message:
                  "Business Unit parents must be ordered before their children.",
              });
            }
            const definition = yield* makeJsonMigration({
              dependencies: parent ? [parent] : [],
              destination: {
                entity: BusinessUnit,
                reference: (entity) => ({
                  id: entity.businessUnitId,
                  key: entity.key,
                }),
                write: (input, references) =>
                  Effect.gen(function* () {
                    const parentId =
                      parent && input.parentKey
                        ? CommerceBusinessUnitId.make(
                            (yield* references.get(parent, input.parentKey)).id
                          )
                        : undefined;
                    return yield* targets.upsertUnit({
                      key: input.key,
                      label: input.label,
                      storeKeys: input.storeKeys,
                      ...(input.billingAddress
                        ? { billingAddress: input.billingAddress }
                        : {}),
                      ...(input.shippingAddress
                        ? { shippingAddress: input.shippingAddress }
                        : {}),
                      ...(parentId ? { parentId } : {}),
                    });
                  }),
              },
              group: "provision",
              id: `business-unit-${sourceRevision(item.key)}`,
              input: {
                items: [item],
                key: (input) => input.key,
                schema: BusinessUnitSourceInput,
              },
              revision,
              store,
            });
            unitDefinitions.set(item.key, definition);
            definitions.push(definition);
          }
          const resolveUnit = (
            references: ProvisioningReferences,
            key: string
          ) => {
            const definition = unitDefinitions.get(key);
            return definition
              ? references.get(definition, key)
              : Effect.fail(
                  new DestinationError({
                    message: "Unknown Business Unit source reference.",
                  })
                );
          };
          const memberships = yield* makeJsonMigration({
            dependencies: [
              common.users,
              common.customers,
              common.identities,
              ...unitDefinitions.values(),
            ],
            destination: {
              entity: BusinessUnitMembership,
              reference: (entity, input) => ({
                id: JSON.stringify([entity.businessUnitId, entity.customerId]),
                key: JSON.stringify([input.businessUnitKey, input.customerKey]),
              }),
              write: (input, references) =>
                Effect.gen(function* () {
                  const unit = yield* resolveUnit(
                    references,
                    input.businessUnitKey
                  );
                  const customer = yield* references.get(
                    common.customers,
                    input.customerKey
                  );
                  const membership = yield* targets.addMembership(
                    {
                      businessUnitId: CommerceBusinessUnitId.make(unit.id),
                      customerId: CommerceCustomerId.make(customer.id),
                    },
                    input.roles
                  );
                  const authUserKey = authUsersByCustomer.get(
                    input.customerKey
                  );
                  if (authUserKey !== undefined) {
                    const user = yield* references.get(
                      common.users,
                      authUserKey
                    );
                    yield* options.auth
                      .setRoles({
                        authUserId: AuthUserId.make(user.id),
                        roles: input.roles,
                        scope: {
                          id: membership.businessUnitId,
                          type: "business-unit",
                        },
                      })
                      .pipe(
                        Effect.mapError(
                          ({ message }) => new DestinationError({ message })
                        )
                      );
                  }
                  return membership;
                }),
            },
            group: "provision",
            id: "business-unit-memberships",
            input: {
              items: inputs.memberships,
              key: (input) =>
                JSON.stringify([input.businessUnitKey, input.customerKey]),
              schema: BusinessUnitMembershipSourceInput,
            },
            revision,
            store,
          });
          const receipt = Schema.Struct({
            id: Schema.NonEmptyString,
            key: Schema.NonEmptyString,
          });
          const companyCatalogs = yield* makeJsonMigration({
            dependencies: definitions,
            destination: {
              entity: receipt,
              reference: (entity) => entity,
              write: (input, references) =>
                Effect.gen(function* () {
                  const locations = new Map<string, string>();
                  for (const unit of inputs.businessUnits) {
                    locations.set(
                      unit.key,
                      (yield* resolveUnit(references, unit.key)).id
                    );
                  }
                  yield* targets.applyCompanyCatalogs(catalog, locations);
                  return input;
                }),
            },
            group: "provision",
            id: "company-catalog-assignments",
            input: {
              items: [{ id: selling.key, key: selling.key }],
              key: (input) => input.key,
              schema: receipt,
            },
            revision,
            store,
          });
          return yield* completeProfileRegistry(
            [...definitions, memberships, companyCatalogs],
            store,
            revision
          );
        }),
      target: targets.target,
    };
  });
