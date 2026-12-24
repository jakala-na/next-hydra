/* oxlint-disable eslint/require-await -- Native HTTP test doubles implement the fetch interface without external I/O. */
import { createApiBuilderFromCtpClient } from "@commercetools/platform-sdk";
import { ClientBuilder } from "@commercetools/ts-client";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";

import { CompanyIdentitySyncFailure } from "./identity-sync";
import { makeCompanyIdentitySyncSource } from "./identity-sync-source";

const client = (httpClient: typeof fetch) =>
  createApiBuilderFromCtpClient(
    new ClientBuilder()
      .withHttpMiddleware({
        enableRetry: false,
        host: "https://api.example.test",
        httpClient,
      })
      .build()
  ).withProjectKey({ projectKey: "test" });

describe("Native company identity source", () => {
  it.effect(
    "combines direct and inherited role keys and excludes inactive units",
    () =>
      Effect.gen(function* () {
        const requested: URL[] = [];
        const source = makeCompanyIdentitySyncSource(
          client(async (input, init) => {
            const request = new Request(input, init);
            const url = new URL(request.url);
            requested.push(url);
            if (url.pathname.endsWith("/customers")) {
              return Response.json({
                results: [
                  {
                    authenticationMode: "ExternalAuth",
                    externalId: "user-a",
                    id: "customer-a",
                  },
                ],
              });
            }
            return Response.json({
              results: [
                {
                  associates: [
                    {
                      associateRoleAssignments: [
                        { associateRole: { key: "buyer" } },
                      ],
                      customer: { id: "customer-a" },
                    },
                  ],
                  id: "unit-a",
                  inheritedAssociates: [
                    {
                      associateRoleAssignments: [
                        { associateRole: { key: "admin" } },
                        { associateRole: { key: "custom-procurement" } },
                      ],
                      customer: { id: "customer-a" },
                    },
                  ],
                  status: "Active",
                },
                {
                  associates: [
                    {
                      associateRoleAssignments: [
                        { associateRole: { key: "admin" } },
                      ],
                      customer: { id: "customer-a" },
                    },
                  ],
                  id: "unit-b",
                  status: "Inactive",
                },
              ],
            });
          })
        );
        expect(yield* source.assignments("user-a")).toEqual({
          "unit-a": ["admin", "buyer", "custom-procurement"],
        });
        expect(requested[0]?.searchParams.get("where")).toBe(
          'externalId="user-a"'
        );
        expect(requested[1]?.searchParams.getAll("where").join(" ")).toContain(
          'inheritedAssociates(customer(id="customer-a"))'
        );
      })
  );
  it.effect(
    "uses versioned checkpoints and distinguishes missing native objects from failed reads",
    () =>
      Effect.gen(function* () {
        let write: Schema.Json | undefined;
        const source = makeCompanyIdentitySyncSource(
          client(async (input, init) => {
            const request = new Request(input, init);
            if (request.method === "GET") {
              return Response.json({ message: "not found" }, { status: 404 });
            }
            write = Schema.decodeSync(Schema.fromJsonString(Schema.Json))(
              await request.text()
            );
            return Response.json({
              value: { ids: ["customer-a"] },
              version: 1,
            });
          })
        );
        expect(yield* source.customer("deleted")).toBeUndefined();
        const checkpoint = yield* source.checkpoint("business-unit-a");
        yield* source.saveCheckpoint("business-unit-a", checkpoint, [
          "customer-a",
        ]);
        expect(write).toEqual({
          container: "company-identity-sync",
          key: "business-unit-a",
          value: { ids: ["customer-a"] },
          version: 0,
        });
        const failed = makeCompanyIdentitySyncSource(
          client(async () =>
            Response.json({ message: "denied" }, { status: 403 })
          )
        );
        const failure = yield* failed.customer("customer-a").pipe(Effect.flip);
        expect(failure).toBeInstanceOf(CompanyIdentitySyncFailure);
        expect(failure.operation).toBe("company.identities.customer");
        expect(failure.message).toContain("HTTP 403");
      })
  );
});
