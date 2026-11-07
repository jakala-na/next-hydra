import { AuthUserId } from "@repo/auth-contract/access-token";
import {
  makeJsonMigration,
  ProvisionedResource,
  readSourceFile,
  readJsonInputs,
} from "@repo/cli-core/json-migrations";
import type { ProvisioningReferences } from "@repo/cli-core/json-migrations";
import {
  CommerceBusinessUnitId,
  CommerceCustomerId,
} from "@repo/commerce-core/domain/commerce-account";
import { CustomerIdentityLinkInput } from "@repo/commerce-core/domain/customer-identity-link";
/* oxlint-disable anti-slop/no-conditional-empty-object-spread -- Schema.optionalKey fields must be omitted when absent, rather than supplied as undefined. */
import {
  authProvisioningJournal,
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
import { Effect, Path, Schema } from "effect";
import { DestinationError } from "migrate-sdk";
import type {
  AnySelfContainedMigrationDefinition,
  Tracking,
} from "migrate-sdk";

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
  readonly projectSetupMigrations?: (
    catalog: ProvisioningCatalog,
    store: ProvisioningStore,
    catalogDefinitions: readonly AnySelfContainedMigrationDefinition[]
  ) => Effect.Effect<
    {
      readonly definitions: readonly AnySelfContainedMigrationDefinition[];
      readonly stores: AnySelfContainedMigrationDefinition;
    },
    DestinationError
  >;
  readonly upsertUnit: (
    input: BusinessUnitInput,
    trackedId?: string
  ) => Effect.Effect<BusinessUnit, DestinationError, Tracking>;
  readonly addMembership: (
    input: BusinessUnitMembershipInput,
    roles: BusinessUnitMembershipSourceInput["roles"]
  ) => Effect.Effect<BusinessUnitMembership, DestinationError, Tracking>;
  readonly companyCatalogMigrations: (
    catalog: ProvisioningCatalog,
    units: ReadonlyMap<string, AnySelfContainedMigrationDefinition>,
    catalogDefinitions: readonly AnySelfContainedMigrationDefinition[],
    store: ProvisioningStore
  ) => Effect.Effect<
    readonly AnySelfContainedMigrationDefinition[],
    DestinationError
  >;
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
    const inputs = yield* loadBusinessUnitProvisioningInputs(
      options.directory,
      catalog.selling.stores.map(({ storeKey }) => storeKey)
    );
    const path = yield* Path.Path;
    const readUnits = readSourceFile(
      readJsonInputs(
        BusinessUnitSourceInput,
        path.resolve(options.directory, "business-units.json")
      )
    );
    const readMemberships = readSourceFile(
      readJsonInputs(
        BusinessUnitMembershipSourceInput,
        path.resolve(options.directory, "business-unit-memberships.json")
      )
    );
    const readIdentityLinks = readSourceFile(
      readJsonInputs(
        CustomerIdentityLinkInput,
        path.resolve(options.directory, "customer-identity-links.json")
      )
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
            options.directory,
            targets,
            options.auth,
            store
          );
          const catalogDefinitions = targets.catalogDefinitions(catalog, store);
          const definitions: AnySelfContainedMigrationDefinition[] = [
            ...common.definitions,
            ...catalogDefinitions,
          ];
          const projectSetup = yield* (
            targets.projectSetupMigrations?.(
              catalog,
              store,
              catalogDefinitions
            ) ?? Effect.succeed(undefined)
          );
          if (projectSetup) {
            definitions.push(...projectSetup.definitions);
          }
          const unitDefinitions = new Map<
            string,
            AnySelfContainedMigrationDefinition
          >();
          for (const { key: unitKey, parentKey } of inputs.businessUnits) {
            const parent = parentKey
              ? unitDefinitions.get(parentKey)
              : undefined;
            if (parentKey && !parent) {
              return yield* new DestinationError({
                message:
                  "Business Unit parents must be ordered before their children.",
              });
            }
            const definition = yield* makeJsonMigration({
              dependencies: [
                ...(projectSetup ? [projectSetup.stores] : []),
                ...(parent ? [parent] : []),
              ],
              destination: {
                entity: BusinessUnit,
                reference: (entity) => ({
                  id: entity.businessUnitId,
                  key: entity.key,
                }),
                write: (input, references, previous) =>
                  Effect.gen(function* () {
                    if (input.parentKey !== parentKey) {
                      return yield* new DestinationError({
                        message:
                          "Business Unit hierarchy changed. Rebuild the setup plan.",
                      });
                    }
                    if (projectSetup) {
                      yield* Effect.forEach(
                        input.storeKeys,
                        (key) => references.get(projectSetup.stores, key),
                        { discard: true }
                      );
                    }
                    const parentId =
                      parent && input.parentKey
                        ? CommerceBusinessUnitId.make(
                            (yield* references.get(parent, input.parentKey)).id
                          )
                        : undefined;
                    return yield* targets.upsertUnit(
                      {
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
                      },
                      previous?.id
                    );
                  }),
              },
              group: "provision",
              id: `business-unit-${sourceRevision(unitKey)}`,
              input: {
                read: readUnits.pipe(
                  Effect.map((units) =>
                    units.filter(({ key }) => key === unitKey)
                  )
                ),
                key: (input) => input.key,
                schema: BusinessUnitSourceInput,
              },
              revision: "business-unit-v1",
              store,
            });
            unitDefinitions.set(unitKey, definition);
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
            dependencies: [common.customers, ...unitDefinitions.values()],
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
                  return yield* targets.addMembership(
                    {
                      businessUnitId: CommerceBusinessUnitId.make(unit.id),
                      customerId: CommerceCustomerId.make(customer.id),
                    },
                    input.roles
                  );
                }),
            },
            group: "provision",
            id: "business-unit-memberships",
            input: {
              read: readMemberships,
              key: (input) =>
                JSON.stringify([input.businessUnitKey, input.customerKey]),
              schema: BusinessUnitMembershipSourceInput,
            },
            revision: "business-unit-membership-v1",
            store,
          });
          const authRoles = yield* makeJsonMigration({
            dependencies: [
              memberships,
              common.identities,
              common.users,
              ...unitDefinitions.values(),
            ],
            destination: {
              entity: ProvisionedResource,
              reference: (entity) => entity,
              write: (input, references) =>
                Effect.gen(function* () {
                  const key = JSON.stringify([
                    input.businessUnitKey,
                    input.customerKey,
                  ]);
                  const membership = yield* references.get(memberships, key);
                  const unit = yield* resolveUnit(
                    references,
                    input.businessUnitKey
                  );
                  const user = yield* references.get(
                    common.users,
                    input.authUserKey
                  );
                  const link = yield* references.get(
                    common.identities,
                    input.authUserKey
                  );
                  if (membership.id !== JSON.stringify([unit.id, link.id])) {
                    return yield* new DestinationError({
                      message:
                        "Role assignment requires the migrated identity link for the declared membership.",
                    });
                  }
                  const journal = yield* authProvisioningJournal;
                  yield* options.auth
                    .setRoles(
                      {
                        authUserId: AuthUserId.make(user.id),
                        roles: input.roles,
                        scope: { id: unit.id, type: "business-unit" },
                      },
                      journal
                    )
                    .pipe(
                      Effect.mapError(
                        ({ message }) => new DestinationError({ message })
                      )
                    );
                  return { id: user.id, key };
                }),
            },
            group: "provision",
            id: "business-unit-auth-roles",
            input: {
              read: Effect.all({
                identityLinks: readIdentityLinks,
                memberships: readMemberships,
              }).pipe(
                Effect.map(({ identityLinks, memberships }) => {
                  const authUsersByCustomer = new Map(
                    identityLinks.map(({ authUserKey, customerKey }) => [
                      customerKey,
                      authUserKey,
                    ])
                  );
                  return memberships.flatMap((input) => {
                    const authUserKey = authUsersByCustomer.get(
                      input.customerKey
                    );
                    return authUserKey === undefined
                      ? []
                      : [{ ...input, authUserKey }];
                  });
                })
              ),
              key: (input) =>
                JSON.stringify([input.businessUnitKey, input.customerKey]),
              schema: Schema.Struct({
                ...BusinessUnitMembershipSourceInput.fields,
                authUserKey: Schema.NonEmptyString,
              }),
            },
            revision: "business-unit-auth-roles-v1",
            store,
          });
          const companyMigrations = yield* targets.companyCatalogMigrations(
            catalog,
            unitDefinitions,
            [...catalogDefinitions, ...(projectSetup?.definitions ?? [])],
            store
          );
          return yield* completeProfileRegistry(
            [...definitions, memberships, authRoles, ...companyMigrations],
            store,
            revision
          );
        }),
      target: targets.target,
    };
  });
