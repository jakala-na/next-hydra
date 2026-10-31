import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { AuthUserId } from "@repo/auth-contract/access-token";
import type { PermissionGrant } from "@repo/auth-contract/permissions";
import type { AuthUserInput } from "@repo/auth-contract/user-input";
import { ProvisionedAuthUser } from "@repo/auth-contract/user-input";
import { provisionMigrationGroup } from "@repo/cli-core/provision-migrations";
import { CommerceBusinessUnitId } from "@repo/commerce-core/domain/commerce-account";
import {
  Customer,
  CommerceCustomerId,
} from "@repo/commerce-core/domain/customer";
import { loadProvisioningCatalog } from "@repo/commerce-core/provisioning/pipeline";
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
} from "migrate-sdk";
import { InMemorySource } from "migrate-sdk/sources/in-memory";
import { InMemoryMigrationStore } from "migrate-sdk/stores/in-memory";

import { BusinessUnit, BusinessUnitMembership } from "../domain/business-unit";
import { companyPermissions } from "../permissions";
import { prepareBusinessUnitProfile } from "./pipeline";
import type { BusinessUnitProvisioningTargets } from "./pipeline";

const directory = import.meta.dirname;
describe("Complete B2B provisioning group", () => {
  it.effect(
    "loads independent entity files through their owning domain schemas",
    () =>
      Effect.gen(function* () {
        const original = yield* loadProvisioningCatalog(directory);
        if (!original.selling) {
          return yield* Effect.die("Missing selling fixture");
        }
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const folder = yield* fs.makeTempDirectoryScoped();
        const { priceLists, pricingGroups, assortments, ...header } =
          original.selling;
        const documents = {
          "setup.json": {
            catalogName: original.files.catalogName,
            catalogFile: "catalog.json",
            sellingFile: "selling.json",
            assignmentsFile: "assignments.json",
            priceListsFile: "price-lists.json",
            pricingGroupsFile: "pricing-groups.json",
            assortmentsFile: "assortments.json",
          },
          "catalog.json": original.catalogs[original.files.catalogName],
          "selling.json": header,
          "assignments.json": {
            assignments: original.plans.map(({ assignment }) => assignment),
          },
          "price-lists.json": priceLists,
          "pricing-groups.json": pricingGroups,
          "assortments.json": assortments,
        };
        for (const [name, value] of Object.entries(documents)) {
          yield* fs.writeFileString(
            path.join(folder, name),
            JSON.stringify(value)
          );
        }
        const loaded = yield* loadProvisioningCatalog(folder);
        expect(loaded.selling).toEqual(original.selling);
        expect(loaded.plans).toEqual(original.plans);
        // A combined file cannot also own arrays supplied separately.
        yield* fs.writeFileString(
          path.join(folder, "selling.json"),
          JSON.stringify(original.selling)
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
          const units = new Set<string>();
          const memberships = new Set<string>();
          const auth = {
            setGrant: (grant: PermissionGrant) =>
              Effect.sync(() => {
                expect(grant.authUserId).toMatch(/^auth:/u);
                expect(
                  memberships.has(
                    JSON.stringify([
                      grant.scope.id,
                      grant.authUserId.replace("auth:", "customer:"),
                    ])
                  )
                ).toBeTruthy();
                writes.push("grant");
                return grant;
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
            addMembership: (input) =>
              Effect.sync(() => {
                expect(units.has(input.businessUnitId)).toBeTruthy();
                expect(customers.has(input.customerId)).toBeTruthy();
                memberships.add(
                  JSON.stringify([input.businessUnitId, input.customerId])
                );
                writes.push("membership");
                return BusinessUnitMembership.make(input);
              }),
            applyCompanyCatalogs: (catalog, locations) =>
              Effect.sync(() => {
                expect(writes).toContain("catalog");
                expect(catalog.plans).toHaveLength(3);
                expect(locations.get("earthworks-service")).toBe(
                  "unit:earthworks-service"
                );
                writes.push("pricing");
              }),
            catalogDefinitions: (_, store) => [
              MigrationDefinition.make({
                group: "catalog",
                id: "test-catalog",
                process: () =>
                  catalogFails
                    ? Effect.fail(
                        new DestinationError({ message: "catalog failed" })
                      )
                    : Effect.sync(() => {
                        writes.push("catalog");
                      }),
                source: InMemorySource.make({
                  identity: SourceIdentity.make({
                    id: "test-catalog-key",
                    schema: SourceIdentity.key("key", Schema.NonEmptyString),
                  }),
                  items: [
                    { identityKey: "catalog", item: "catalog", version: "v1" },
                  ],
                  sourceSchema: Schema.String,
                }),
                store,
              }),
            ],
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
            target: "commerce:test-project",
            upsertUnit: (input) =>
              Effect.sync(() => {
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
            "mapping-v1",
            companyPermissions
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
            ).toHaveLength(4);
            expect(writes.filter((value) => value === "grant")).toHaveLength(2);
            expect(writes).toContain("pricing");
            const count = writes.length;
            yield* provisionMigrationGroup(registry, "provision");
            expect(writes).toHaveLength(count);
          }
        }).pipe(Effect.provide(NodeServices.layer))
    );
  }
});
