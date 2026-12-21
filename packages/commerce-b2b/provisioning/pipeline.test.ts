import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { AuthUserId } from "@repo/auth-contract/access-token";
import type { AuthDataProvisionerValue } from "@repo/auth-contract/data-provisioning";
import type { AuthUserInput } from "@repo/auth-contract/user-input";
import { ProvisionedAuthUser } from "@repo/auth-contract/user-input";
import {
  makeJsonMigration,
  ProvisionedResource,
} from "@repo/cli-core/json-migrations";
import { provisionMigrationGroup } from "@repo/cli-core/provision-migrations";
import { CommerceBusinessUnitId } from "@repo/commerce-core/domain/commerce-account";
import {
  Customer,
  CommerceCustomerId,
} from "@repo/commerce-core/domain/customer";
import { loadProvisioningCatalog } from "@repo/commerce-data/migrate";
import {
  Effect,
  Redacted,
  Schema,
  ConfigProvider,
  FileSystem,
  Path,
} from "effect";
import {
  DestinationError,
  MigrationDefinition,
  SourceIdentity,
  Tracking,
} from "migrate-sdk";
import { InMemorySource } from "migrate-sdk/sources/in-memory";
import { InMemoryMigrationStore } from "migrate-sdk/stores/in-memory";

import { BusinessUnit, BusinessUnitMembership } from "../domain/business-unit";
import { prepareBusinessUnitProfile } from "./pipeline";
import type { BusinessUnitProvisioningTargets } from "./pipeline";

const directory = import.meta.dirname;
describe("Complete B2B provisioning group", () => {
  it.effect(
    "loads independent entity files through their owning domain schemas",
    () =>
      Effect.gen(function* () {
        const original = yield* loadProvisioningCatalog(directory);
        if (!original.storeSetup) {
          return yield* Effect.die("Missing store setup fixture");
        }
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const folder = yield* fs.makeTempDirectoryScoped();
        const { priceLists, pricingGroups, assortments, ...header } =
          original.storeSetup;
        const documents = {
          "assignments.json": {
            assignments: original.plans.map(({ assignment }) => assignment),
          },
          "assortments.json": assortments,
          "catalog.json": original.catalogs[original.files.catalogName],
          "price-lists.json": priceLists,
          "pricing-groups.json": pricingGroups,
          "setup.json": {
            assignmentsFile: "assignments.json",
            assortmentsFile: "assortments.json",
            catalogFile: "catalog.json",
            catalogName: original.files.catalogName,
            priceListsFile: "price-lists.json",
            pricingGroupsFile: "pricing-groups.json",
            storesFile: "stores.json",
          },
          "stores.json": header,
        };
        for (const [name, value] of Object.entries(documents)) {
          yield* fs.writeFileString(
            path.join(folder, name),
            JSON.stringify(value)
          );
        }
        const loaded = yield* loadProvisioningCatalog(folder);
        expect(loaded.storeSetup).toEqual(original.storeSetup);
        expect(loaded.plans).toEqual(original.plans);
        // A combined file cannot also own arrays supplied separately.
        yield* fs.writeFileString(
          path.join(folder, "stores.json"),
          JSON.stringify(original.storeSetup)
        );
        expect(
          yield* loadProvisioningCatalog(folder).pipe(Effect.isFailure)
        ).toBeTruthy();
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
  );

  for (const catalogFails of [false, true]) {
    it.effect(
      catalogFails
        ? "fails the whole group when a catalog prerequisite fails"
        : "resolves the full graph into native identities and skips unchanged successful records",
      () =>
        Effect.gen(function* () {
          const writes: string[] = [];
          const customers = new Set<string>();
          const stores = new Set<string>();
          const units = new Set<string>();
          const memberships = new Map<string, readonly string[]>();
          const projected = new Set<string>();
          const auth: AuthDataProvisionerValue = {
            setGrant: () => Effect.die("B2B must provision scoped roles"),
            setRoles: ({ authUserId, roles, scope }) =>
              Effect.sync(() => {
                expect(scope.type).toBe("business-unit");
                const key = JSON.stringify([
                  scope.id,
                  authUserId.replace("auth:", "customer:"),
                ]);
                expect(memberships.get(key)).toEqual(roles);
                projected.add(key);
                writes.push("roles");
              }),
            target: "auth:test-client",
            upsertUser: (input: AuthUserInput) =>
              Effect.sync(() => {
                writes.push(`auth:${input.key}`);
                return ProvisionedAuthUser.make({
                  email: input.email,
                  firstName: input.firstName ?? null,
                  id: AuthUserId.make(`auth:${input.key}`),
                  key: input.key,
                  lastName: input.lastName ?? null,
                  profilePictureUrl: null,
                });
              }),
          };
          const targets: BusinessUnitProvisioningTargets = {
            addMembership: (input, roles) =>
              Effect.sync(() => {
                expect(units.has(input.businessUnitId)).toBeTruthy();
                expect(customers.has(input.customerId)).toBeTruthy();
                memberships.set(
                  JSON.stringify([input.businessUnitId, input.customerId]),
                  roles
                );
                writes.push("membership");
                return BusinessUnitMembership.make(input);
              }),
            catalogDefinitions: (_, store) =>
              Effect.succeed([
                MigrationDefinition.make({
                  group: "catalog",
                  id: "test-catalog",
                  process: () =>
                    catalogFails
                      ? Effect.fail(
                          new DestinationError({ message: "catalog failed" })
                        )
                      : Effect.gen(function* () {
                          writes.push("catalog");
                          yield* Tracking.setRecord({
                            id: "catalog",
                            key: "catalog",
                          });
                        }),
                  source: InMemorySource.make({
                    identity: SourceIdentity.make({
                      id: "test-catalog-key",
                      schema: SourceIdentity.key("key", Schema.NonEmptyString),
                    }),
                    items: [
                      {
                        identityKey: "catalog",
                        item: "catalog",
                        version: "v1",
                      },
                    ],
                    sourceSchema: Schema.String,
                  }),
                  store,
                  tracking: Tracking.record({
                    id: "test-catalog-reference@v1",
                    schema: ProvisionedResource,
                  }),
                }),
              ]),
            companyCatalogMigrations: (
              catalog,
              unitDefinitions,
              definitions,
              store
            ) =>
              Effect.gen(function* () {
                expect(catalog.plans).toHaveLength(5);
                const unit = unitDefinitions.get("earthworks-service");
                const products = definitions.find(
                  ({ id }) => id === "test-catalog"
                );
                if (!unit || !products) {
                  return yield* new DestinationError({
                    message: "Missing fixture prerequisites",
                  });
                }
                const pricing = yield* makeJsonMigration({
                  dependencies: [unit, products],
                  destination: {
                    entity: ProvisionedResource,
                    reference: (entity) => entity,
                    write: (input, references) =>
                      Effect.gen(function* () {
                        yield* references.get(products, "catalog");
                        const location = yield* references.get(
                          unit,
                          "earthworks-service"
                        );
                        expect(location.id).toBe("unit:earthworks-service");
                        writes.push("pricing");
                        return input;
                      }),
                  },
                  group: "provision",
                  id: "test-company-prices",
                  input: {
                    items: [{ id: "price", key: "price" }],
                    key: (input) => input.key,
                    schema: ProvisionedResource,
                  },
                  revision: "v1",
                  store,
                });
                return [pricing];
              }),
            customers: {
              entity: Customer,
              reference: (entity) => ({
                id: entity.customerId,
                key: entity.key ?? "",
              }),
              write: (input) =>
                Effect.sync(() => {
                  const id = CommerceCustomerId.make(`customer:${input.key}`);
                  customers.add(id);
                  writes.push(id);
                  return Customer.make({
                    ...input,
                    customerId: id,
                    firstName: input.firstName ?? Redacted.make(""),
                    lastName: input.lastName ?? Redacted.make(""),
                  });
                }),
            },
            linkIdentity: (input) =>
              Effect.sync(() => {
                expect(customers.has(input.customerId)).toBeTruthy();
                writes.push("identity");
                return input;
              }),
            projectSetupMigrations: (catalog, store) =>
              Effect.gen(function* () {
                const storeMigration = yield* makeJsonMigration({
                  destination: {
                    entity: ProvisionedResource,
                    reference: (resource) => resource,
                    write: (resource) =>
                      Effect.sync(() => {
                        stores.add(resource.key);
                        return resource;
                      }),
                  },
                  group: "project-setup",
                  id: "test-stores",
                  input: {
                    items: (catalog.storeSetup?.stores ?? []).map(
                      ({ storeKey }) => ({
                        id: `store:${storeKey}`,
                        key: storeKey,
                      })
                    ),
                    key: (resource) => resource.key,
                    schema: ProvisionedResource,
                  },
                  revision: "test-stores-v1",
                  store,
                });
                return {
                  definitions: [storeMigration],
                  stores: storeMigration,
                };
              }),
            target: "commerce:test-project",
            upsertUnit: (input) =>
              Effect.sync(() => {
                expect(
                  input.storeKeys.every((key) => stores.has(key))
                ).toBeTruthy();
                if (input.parentId) {
                  expect(units.has(input.parentId)).toBeTruthy();
                }
                const id = CommerceBusinessUnitId.make(`unit:${input.key}`);
                units.add(id);
                writes.push(id);
                return BusinessUnit.make({ ...input, businessUnitId: id });
              }),
          };
          const profile = yield* prepareBusinessUnitProfile(
            { auth, config: ConfigProvider.fromEnv(), directory },
            targets,
            "mapping-v1"
          );
          const state = InMemoryMigrationStore.makeState();
          const registry = yield* profile.build(
            InMemoryMigrationStore.layer(state)
          );
          const plan = yield* registry.planRun({
            group: "provision",
            withDependencies: true,
          });
          expect(plan.includedDefinitionIds).toContain("test-catalog");
          expect(writes).toEqual([]);
          const result = yield* provisionMigrationGroup(
            registry,
            "provision"
          ).pipe(Effect.result);
          if (catalogFails) {
            expect(result._tag).toBe("Failure");
            expect(writes).not.toContain("pricing");
          } else {
            expect(result._tag).toBe("Success");
            expect(
              writes.filter((value) => value === "membership")
            ).toHaveLength(6);
            expect(projected).toEqual(new Set(memberships.keys()));
            expect(writes).toContain("pricing");
            const count = writes.length;
            yield* provisionMigrationGroup(registry, "provision");
            expect(writes).toHaveLength(count);
          }
        }).pipe(Effect.provide(NodeServices.layer))
    );
  }
});
