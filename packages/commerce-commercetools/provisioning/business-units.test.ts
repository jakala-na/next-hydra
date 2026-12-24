/* oxlint-disable vitest/max-expects -- This integration scenario verifies one complete provisioning and retry protocol. */
import { createApiBuilderFromCtpClient } from "@commercetools/platform-sdk";
import { ClientBuilder } from "@commercetools/ts-client";
import { expect, layer } from "@effect/vitest";
import {
  BusinessUnitInput,
  BusinessUnitMembershipInput,
} from "@repo/commerce-b2b/domain/business-unit";
import { CustomerIdentityLink } from "@repo/commerce-core/domain/customer-identity-link";
import { Effect, Schema } from "effect";

import { testTracking } from "../catalog/tracking.test-fixture";
import { makeBusinessUnitProvisioner } from "./business-units";
import { makeIdentityLinkDestination } from "./identity-links";

const rejectWrites: typeof fetch = async (request, init) => {
  const native = new Request(request, init);
  if (native.method === "GET") {
    return await Promise.resolve(
      Response.json({
        results: native.url.includes("/stores") ? [{ key: "trade" }] : [],
      })
    );
  }
  return await Promise.resolve(
    Response.json(
      {
        errors: [
          {
            code: "InvalidJsonInput",
            detailedErrorMessage:
              "field 'storeMode' needs to be present once stores are set",
            message: "Request body does not contain valid JSON.",
          },
        ],
        message: "Request body does not contain valid JSON.",
      },
      { status: 400 }
    )
  );
};

layer(testTracking)(
  "Commercetools setup destinations through the native SDK",
  (it) => {
    it.effect("reports the provider's invalid draft detail", () =>
      Effect.gen(function* () {
        const sdk = new ClientBuilder()
          .withHttpMiddleware({
            enableRetry: false,
            host: "https://example.test",
            httpClient: rejectWrites,
          })
          .build();
        const api = createApiBuilderFromCtpClient(sdk).withProjectKey({
          projectKey: "fixtures",
        });
        const destination = makeBusinessUnitProvisioner(Effect.succeed(api));
        const input = yield* Schema.decodeEffect(BusinessUnitInput)({
          key: "unit",
          label: "Warehouse",
          storeKeys: ["trade"],
        });
        const error = yield* Effect.flip(destination.upsertUnit(input));
        expect(error.message).toBe(
          "Commercetools company setup failed (HTTP 400) — InvalidJsonInput: field 'storeMode' needs to be present once stores are set"
        );
      })
    );

    it.effect(
      "uses provisioned Stores for Business Units, preserves membership on retry and links the resolved identity",
      () =>
        Effect.gen(function* () {
          const writes: Record<string, Schema.Json>[] = [];
          let unit: Record<string, Schema.Json> | undefined;
          let externalId: string | undefined;
          const customer = () => ({
            authenticationMode: "ExternalAuth",
            externalId,
            id: "customer-1",
            version: 2,
          });
          const fetcher: typeof fetch = async (request, init) => {
            const native = new Request(request, init);
            const url = new URL(native.url);
            if (native.method === "GET") {
              if (url.pathname.includes("/stores")) {
                return Response.json({
                  results: [{ id: "store-1", key: "trade" }],
                });
              }
              if (url.pathname.includes("/associate-roles")) {
                return Response.json({ id: "role-1", key: "buyer" });
              }
              if (url.pathname.includes("/customers/")) {
                return Response.json(customer());
              }
              if (url.pathname.endsWith("/customers")) {
                return Response.json({
                  results: externalId ? [customer()] : [],
                });
              }
              if (url.pathname.endsWith("/business-units")) {
                return Response.json({ results: unit ? [unit] : [] });
              }
              return Response.json(unit);
            }
            const body = Schema.decodeSync(
              Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json))
            )(await native.text());
            writes.push(body);
            if (url.pathname.includes("/customers/")) {
              externalId = "auth-1";
              return Response.json(customer());
            }
            if (unit) {
              const [action] = Schema.decodeUnknownSync(
                Schema.Struct({
                  actions: Schema.NonEmptyArray(
                    Schema.Struct({ associate: Schema.Json })
                  ),
                })
              )(body).actions;
              unit = {
                ...unit,
                associates: [action.associate],
                version: 2,
              };
            } else {
              unit = {
                ...body,
                addresses: [],
                associates: [],
                id: "unit-1",
                storeMode: "Explicit",
                stores: [{ key: "trade" }],
                version: 1,
              };
            }
            return Response.json(unit);
          };
          const sdk = new ClientBuilder()
            .withHttpMiddleware({
              enableRetry: false,
              host: "https://example.test",
              httpClient: fetcher,
            })
            .build();
          const client = Effect.succeed(
            createApiBuilderFromCtpClient(sdk).withProjectKey({
              projectKey: "fixtures",
            })
          );
          const destination = makeBusinessUnitProvisioner(client);
          const input = yield* Schema.decodeEffect(BusinessUnitInput)({
            key: "unit",
            label: "Warehouse",
            shippingAddress: {
              addressLine1: "12 Main Street",
              city: "London",
              country: "GB",
              postalCode: "SW1A 1AA",
            },
            storeKeys: ["trade"],
          });
          const created = yield* destination.upsertUnit(input);
          expect(created.businessUnitId).toBe("unit-1");
          expect(writes[0]).toMatchObject({
            addresses: [{ streetName: "12 Main Street" }],
            associateMode: "Explicit",
            storeMode: "Explicit",
            stores: [{ key: "trade" }],
            unitType: "Company",
          });
          expect(JSON.stringify(writes[0])).not.toContain("streetNumber");
          const membership = yield* Schema.decodeEffect(
            BusinessUnitMembershipInput
          )({
            businessUnitId: "unit-1",
            customerId: "customer-1",
          });
          yield* destination.addMembership(membership, ["buyer"]);
          yield* destination.addMembership(membership, ["buyer"]);
          yield* destination.addMembership(membership, ["admin"]);
          expect(
            writes.filter((write) =>
              JSON.stringify(write).includes("addAssociate")
            )
          ).toHaveLength(1);
          expect(writes[2]).toMatchObject({
            actions: [
              {
                action: "changeAssociate",
                associate: {
                  associateRoleAssignments: [
                    { associateRole: { key: "admin" } },
                  ],
                },
              },
            ],
          });
          const identity = yield* Schema.decodeEffect(CustomerIdentityLink)({
            authUserId: "auth-1",
            customerId: "customer-1",
          });
          const link = makeIdentityLinkDestination(client);
          yield* link(identity);
          yield* link(identity);
          expect(
            writes.filter((write) =>
              JSON.stringify(write).includes("setExternalId")
            )
          ).toHaveLength(1);
          expect(
            yield* link({
              ...identity,
              authUserId: (yield* Schema.decodeEffect(CustomerIdentityLink)({
                authUserId: "different-auth",
                customerId: "customer-1",
              })).authUserId,
            }).pipe(Effect.isFailure)
          ).toBeTruthy();
        })
    );
  }
);
