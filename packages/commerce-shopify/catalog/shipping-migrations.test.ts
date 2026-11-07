import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { makeJsonMigration } from "@repo/cli-core/json-migrations";
import { provisionMigrationGroup } from "@repo/cli-core/provision-migrations";
import { readShippingSetup } from "@repo/commerce-core/provisioning/shipping";
import { Effect, FileSystem, Schema } from "effect";
import {
  DestinationChangeDescriptor,
  DestinationError,
  MigrationDefinitionRegistry,
  MigrationExecution,
  MigrationStore,
  Tracking,
} from "migrate-sdk";
import { FileMigrationStore } from "migrate-sdk/stores/file";
import { InMemoryMigrationStore } from "migrate-sdk/stores/in-memory";
import { vi } from "vitest";

import { makeCatalogAdmin } from "./admin";
import { defineCatalogMigrationConfig } from "./migration-config";
import { makeShippingMigrations } from "./shipping-migrations";

const binding = {
  locationGroupId: "gid://shopify/DeliveryLocationGroup/2",
  profileId: "gid://shopify/DeliveryProfile/1",
};
const file = new URL(
  "../../commerce-core/provisioning/shipping.example.json",
  import.meta.url
);
const settings = { domain: "fixture.myshopify.com", token: "fixture" };
const zoneId = "gid://shopify/DeliveryZone/3";
const methodId = "gid://shopify/DeliveryMethodDefinition/4";
const RequestBody = Schema.fromJsonString(
  Schema.Struct({
    query: Schema.String,
    variables: Schema.Struct({
      profile: Schema.optionalKey(
        Schema.Struct({
          locationGroupsToUpdate: Schema.Tuple([
            Schema.Struct({
              zonesToCreate: Schema.optionalKey(Schema.Json),
              zonesToUpdate: Schema.optionalKey(
                Schema.Tuple([Schema.Struct({ id: Schema.String })])
              ),
            }),
          ]),
        })
      ),
    }),
  })
);
const fixture = (throttle = false) => {
  const pageInfo = { hasNextPage: false };
  const methods: { id: string }[] = [];
  const zone = {
    methodDefinitions: { nodes: methods, pageInfo },
    zone: { id: zoneId },
  };
  const zones: (typeof zone)[] = [];
  const profile = {
    coversAllItems: true,
    id: binding.profileId,
    profileLocationGroups: [
      {
        locationGroup: { id: binding.locationGroupId },
        locationGroupZones: { nodes: zones, pageInfo },
      },
    ],
  };
  const writes: string[] = [];
  const fetchApi: typeof fetch = async (url, init) => {
    const { query, variables } = Schema.decodeSync(RequestBody)(
      await new Request(url, init).text()
    );
    if (query.startsWith("query")) {
      return Response.json({ data: { deliveryProfile: profile } });
    }
    const input = variables.profile?.locationGroupsToUpdate[0];
    if (input?.zonesToCreate !== undefined) {
      writes.push("zone");
      if (throttle && writes.length === 1) {
        return Response.json({
          errors: [{ extensions: { code: "THROTTLED" }, message: "Throttled" }],
        });
      }
      zones.push(zone);
    } else {
      expect(input?.zonesToUpdate?.[0].id).toBe(zoneId);
      writes.push("method");
      methods.push({ id: methodId });
    }
    return Response.json({
      data: { deliveryProfileUpdate: { profile, userErrors: [] } },
    });
  };
  const store = InMemoryMigrationStore.layer();
  const definitions = makeShippingMigrations({
    admin: makeCatalogAdmin(Effect.succeed(settings), fetchApi),
    binding,
    read: readShippingSetup(file),
    store,
  });
  return { definitions, fetchApi, store, writes };
};

describe("Shopify shipping setup", () => {
  it.effect(
    "retries a confirmed Shopify throttle without adopting a Zone",
    () =>
      Effect.gen(function* () {
        const { definitions, writes } = fixture(true);
        const registry = MigrationDefinitionRegistry.make({
          definitions: yield* definitions,
        });
        const run = provisionMigrationGroup(registry, "project-setup");
        yield* run.pipe(Effect.flip);
        yield* run;
        expect(writes).toEqual(["zone", "zone", "method"]);
      })
  );

  it.effect(
    "preserves the confirmed Zone and Method on an unchanged update",
    () =>
      Effect.gen(function* () {
        const { definitions, store, writes } = fixture();
        const [zones, methods] = yield* definitions;
        const registry = MigrationDefinitionRegistry.make({
          definitions: [zones, methods],
        });
        yield* provisionMigrationGroup(registry, "project-setup");
        yield* Effect.scoped(
          Effect.gen(function* () {
            const started = yield* MigrationExecution.make({ registry }).run({
              group: "project-setup",
              update: true,
            });
            if (started.kind !== "completed" && started.handle !== undefined) {
              yield* started.handle.wait;
            }
          })
        );
        const [zone, method] = yield* Effect.gen(function* () {
          const state = yield* MigrationStore;
          return [
            (yield* state.listItemStates(zones.id))[0],
            (yield* state.listItemStates(methods.id))[0],
          ];
        }).pipe(Effect.provide(store));
        expect(zone).toMatchObject({
          journal: {
            process: {
              entries: [{ value: { operation: "deliveryProfileUpdate" } }],
            },
          },
          status: "migrated",
          trackingRecord: { id: zoneId },
        });
        expect(method).toMatchObject({
          status: "migrated",
          trackingRecord: { id: methodId },
        });
        expect(writes).toEqual(["zone", "method"]);
      })
  );

  it.effect("keeps shipping records when the catalog publication changes", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const stateDirectory = yield* fs.makeTempDirectoryScoped();
      const { fetchApi, writes } = fixture();
      const environment = {
        SHOPIFY_ADMIN_ACCESS_TOKEN: settings.token,
        SHOPIFY_STORE_DOMAIN: settings.domain,
      };
      yield* Effect.acquireRelease(
        Effect.sync(() => vi.stubGlobal("fetch", fetchApi)),
        () => Effect.sync(() => vi.unstubAllGlobals())
      );
      const configure = (publicationId?: string) =>
        Effect.promise(
          async () =>
            await defineCatalogMigrationConfig({
              catalogs: {},
              environment: {
                ...environment,
                SHOPIFY_CATALOG_PUBLICATION_ID: publicationId,
              },
              shipping: { ...binding, file },
              stateDirectory,
            })
        );
      const first = yield* configure();
      yield* provisionMigrationGroup(first.registry, "project-setup");
      const second = yield* configure("gid://shopify/Publication/5");
      yield* provisionMigrationGroup(second.registry, "project-setup");
      expect(writes).toEqual(["zone", "method"]);
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("Migrate SDK destination journal", () => {
  it.effect(
    "preserves acknowledged writes from consecutive failed attempts",
    () =>
      Effect.gen(function* () {
        const Input = Schema.Struct({ key: Schema.NonEmptyString });
        const Entity = Schema.Struct({
          ...Input.fields,
          id: Schema.NonEmptyString,
        });
        const fs = yield* FileSystem.FileSystem;
        const directory = yield* fs.makeTempDirectoryScoped();
        const store = FileMigrationStore.layer({ directory });
        const descriptor = DestinationChangeDescriptor.make(
          "acknowledged-write@v1",
          Schema.Int
        );
        let writes = 0;
        const definition = yield* makeJsonMigration({
          destination: {
            entity: Entity,
            reference: (entity) => ({ id: entity.id, key: entity.key }),
            write: () =>
              Effect.gen(function* () {
                yield* Tracking.recordChange(descriptor, ++writes).pipe(
                  Effect.mapError(
                    (cause) =>
                      new DestinationError({
                        cause,
                        message: "Could not journal write",
                      })
                  )
                );
                return yield* new DestinationError({
                  message: "Later step failed",
                });
              }),
          },
          group: "provision",
          id: "customers",
          input: {
            items: [{ key: "customer" }],
            key: (item) => item.key,
            schema: Input,
          },
          revision: "v1",
          store,
        });
        const registry = MigrationDefinitionRegistry.make({
          definitions: [definition],
        });
        const run = provisionMigrationGroup(registry, "provision").pipe(
          Effect.flip
        );
        yield* run;
        yield* run;
        const [item] = yield* MigrationStore.pipe(
          Effect.flatMap((state) => state.listItemStates(definition.id)),
          Effect.provide(FileMigrationStore.layer({ directory }))
        );
        expect(item?.journal?.processAttempts?.[0]?.entries[0]).toMatchObject({
          value: 1,
        });
        expect(item?.journal?.process.entries[0]).toMatchObject({ value: 2 });
        expect(item?.journal?.processAttempts?.[0]?.runId).not.toBe(
          item?.journal?.process.runId
        );
      }).pipe(Effect.provide(NodeServices.layer))
  );
});
