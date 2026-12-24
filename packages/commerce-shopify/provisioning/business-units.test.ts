/* oxlint-disable vitest/max-expects -- This integration scenario verifies one complete provisioning and retry protocol. */
import { expect, layer } from "@effect/vitest";
import {
  BusinessUnitInput,
  BusinessUnitMembershipInput,
} from "@repo/commerce-b2b/domain/business-unit";
import { CustomerIdentityLink } from "@repo/commerce-core/domain/customer-identity-link";
import { Effect, Schema } from "effect";

import { journalCatalogAdmin, makeCatalogAdmin } from "../admin/client";
import { testTracking } from "../catalog/tracking.test-fixture";
import { makeBusinessUnitProvisioner } from "./business-units";
import { makeIdentityLinkDestination } from "./identity-links";

const requestSchema = Schema.fromJsonString(
  Schema.Struct({
    query: Schema.String,
    variables: Schema.Record(Schema.String, Schema.Json),
  })
);
const result = (key: string, value: Schema.Json) =>
  Response.json({ data: { [key]: value } });

const fixture = () => {
  const fields = new Map<
    string,
    {
      key: string;
      value: string;
      compareDigest: string;
    }
  >();
  const locations = new Map<
    string,
    {
      id: string;
      externalId: string;
      company: {
        id: string;
        externalId: string;
        defaultRole: {
          id: string;
        };
      };
    }
  >();
  let companyCreates = 0;
  let failCreateResponse = false;
  let failLookupResponse = false;
  let hideSearch = false;
  let linkedContact = false;
  let locationCreates = 0;
  let roleAssignments = 0;
  const roles = new Set<string>();
  const fetcher: typeof fetch = async (request, init) => {
    const input = Schema.decodeSync(requestSchema)(
      await new Request(request, init).text()
    );
    const { query, variables } = input;

    if (query.includes("CompanyStorageRead")) {
      return result("shop", {
        id: "gid://shopify/Shop/1",
        metafield:
          fields.get(JSON.stringify([variables.namespace, variables.key])) ??
          null,
      });
    }
    if (query.includes("CompanyStorageWrite")) {
      const [value] = Schema.decodeUnknownSync(
        Schema.Array(
          Schema.Struct({
            compareDigest: Schema.NullOr(Schema.String),
            key: Schema.String,
            namespace: Schema.String,
            value: Schema.String,
          })
        )
      )(variables.metafields);
      if (!value) {
        throw new Error("Missing storage write");
      }
      const key = JSON.stringify([value.namespace, value.key]);
      const previous = fields.get(key);
      if ((previous?.compareDigest ?? null) !== value.compareDigest) {
        return result("metafieldsSet", {
          userErrors: [{ code: "INVALID_COMPARE_DIGEST", message: "conflict" }],
        });
      }
      fields.set(key, {
        compareDigest: String(fields.size + 1),
        key: value.key,
        value: value.value,
      });
      return result("metafieldsSet", { userErrors: [] });
    }
    if (query.includes("ProvisioningLocations")) {
      const key = Schema.decodeSync(Schema.fromJsonString(Schema.String))(
        Schema.decodeUnknownSync(Schema.String)(variables.query).slice(
          "external_id:".length
        )
      );
      return result("companyLocations", {
        nodes: hideSearch
          ? []
          : [...locations.values()].filter(
              (location) => location.externalId === key
            ),
        pageInfo: { hasNextPage: false },
      });
    }
    if (query.includes("ProvisioningLocation(")) {
      return result(
        "companyLocation",
        locations.get(Schema.decodeUnknownSync(Schema.String)(variables.id)) ??
          null
      );
    }
    if (query.includes("ProvisioningCompanies")) {
      if (failLookupResponse) {
        failLookupResponse = false;
        return new Response("read failed", { status: 400 });
      }
      return result("companies", {
        nodes: [],
        pageInfo: { hasNextPage: false },
      });
    }
    if (query.includes("ProvisioningCompanyCreate")) {
      const value = Schema.decodeUnknownSync(
        Schema.Struct({
          company: Schema.Struct({ externalId: Schema.String }),
          companyLocation: Schema.Struct({ externalId: Schema.String }),
        })
      )(variables.input);
      companyCreates += 1;
      const company = {
        defaultRole: { id: "gid://shopify/CompanyContactRole/1" },
        externalId: value.company.externalId,
        id: "gid://shopify/Company/1",
      };
      const location = {
        company,
        externalId: value.companyLocation.externalId,
        id: "gid://shopify/CompanyLocation/1",
      };
      locations.set(location.id, location);
      if (failCreateResponse) {
        failCreateResponse = false;
        return new Response("uncertain", { status: 500 });
      }
      return result("companyCreate", {
        company: {
          id: company.id,
          locations: { nodes: [location], pageInfo: { hasNextPage: false } },
        },
        userErrors: [],
      });
    }
    if (query.includes("ProvisioningLocationCreate")) {
      const value = Schema.decodeUnknownSync(
        Schema.Struct({ externalId: Schema.String })
      )(variables.input);
      locationCreates += 1;
      const parent = locations.get("gid://shopify/CompanyLocation/1");
      if (!parent) {
        throw new Error("Missing parent");
      }
      const location = {
        ...parent,
        externalId: value.externalId,
        id: "gid://shopify/CompanyLocation/2",
      };
      locations.set(location.id, location);
      return result("companyLocationCreate", {
        companyLocation: location,
        userErrors: [],
      });
    }
    if (query.includes("ProvisioningLocationUpdate")) {
      return result("companyLocationUpdate", {
        companyLocation: { id: variables.id ?? "" },
        userErrors: [],
      });
    }
    if (query.includes("ProvisioningCustomerContacts")) {
      return result("customer", {
        companyContactProfiles: linkedContact
          ? [
              {
                company: { id: "gid://shopify/Company/1" },
                id: "gid://shopify/CompanyContact/1",
                roleAssignments: {
                  nodes: [...roles].map((id) => ({ companyLocation: { id } })),
                  pageInfo: { hasNextPage: false },
                },
              },
            ]
          : [],
        id: variables.id ?? "",
      });
    }
    if (query.includes("ProvisioningContactAssign")) {
      linkedContact = true;
      return result("companyAssignCustomerAsContact", {
        companyContact: { id: "gid://shopify/CompanyContact/1" },
        userErrors: [],
      });
    }
    if (query.includes("ProvisioningContactRole")) {
      roleAssignments += 1;
      roles.add(Schema.decodeUnknownSync(Schema.String)(variables.location));
      return result("companyContactAssignRole", {
        companyContactRoleAssignment: {
          id: "gid://shopify/CompanyContactRoleAssignment/1",
        },
        userErrors: [],
      });
    }
    throw new Error(`Unexpected operation: ${query}`);
  };
  const admin = journalCatalogAdmin(
    makeCatalogAdmin(
      Effect.succeed({ domain: "fixtures.myshopify.com", token: "test" }),
      fetcher
    )
  );
  return {
    counts: () => ({ companyCreates, locationCreates, roleAssignments }),
    destination: makeBusinessUnitProvisioner(admin),
    failCompanyLookup: () => {
      failLookupResponse = true;
    },
    link: makeIdentityLinkDestination(admin),
    search: (visible: boolean) => {
      hideSearch = !visible;
    },
    uncertainCreate: () => {
      failCreateResponse = true;
    },
  };
};
layer(testTracking)("Shopify setup destinations", (it) => {
  it.effect(
    "maps a parent and child to distinct locations in one company and attaches buyer memberships by ID",
    () =>
      Effect.gen(function* () {
        const target = fixture();
        const input = yield* Schema.decodeEffect(BusinessUnitInput)({
          key: "company",
          label: "Company",
          storeKeys: ["trade"],
        });
        const parent = yield* target.destination.upsertUnit(input);
        const child = yield* target.destination.upsertUnit({
          ...input,
          key: (yield* Schema.decodeEffect(BusinessUnitInput)({
            key: "warehouse",
            label: "Warehouse",
            storeKeys: ["trade"],
          })).key,
          parentId: parent.businessUnitId,
        });
        yield* target.destination.upsertUnit(input, parent.businessUnitId);
        const membership = yield* Schema.decodeEffect(
          BusinessUnitMembershipInput
        )({
          businessUnitId: child.businessUnitId,
          customerId: "gid://shopify/Customer/1",
        });
        yield* target.destination.addMembership(membership);
        yield* target.destination.addMembership(membership);
        expect(target.counts()).toEqual({
          companyCreates: 1,
          locationCreates: 1,
          roleAssignments: 1,
        });
        const identity = yield* Schema.decodeEffect(CustomerIdentityLink)({
          authUserId: "auth-1",
          customerId: "gid://shopify/Customer/1",
        });
        yield* target.link(identity);
        yield* target.link(identity);
        expect(
          yield* target
            .link(
              yield* Schema.decodeEffect(CustomerIdentityLink)({
                authUserId: "auth-1",
                customerId: "gid://shopify/Customer/2",
              })
            )
            .pipe(Effect.isFailure)
        ).toBeTruthy();
      })
  );
  it.effect(
    "can retry when the root lookup fails before company creation",
    () =>
      Effect.gen(function* () {
        const target = fixture();
        const input = yield* Schema.decodeEffect(BusinessUnitInput)({
          key: "company",
          label: "Company",
          storeKeys: ["trade"],
        });
        target.failCompanyLookup();
        yield* target.destination.upsertUnit(input).pipe(Effect.flip);
        yield* target.destination.upsertUnit(input);
        expect(target.counts().companyCreates).toBe(1);
      })
  );
  it.effect(
    "reserves an uncertain create and never duplicates it while search indexing lags",
    () =>
      Effect.gen(function* () {
        const target = fixture();
        const input = yield* Schema.decodeEffect(BusinessUnitInput)({
          key: "company",
          label: "Company",
          storeKeys: ["trade"],
        });
        target.uncertainCreate();
        expect(
          yield* target.destination.upsertUnit(input).pipe(Effect.isFailure)
        ).toBeTruthy();
        target.search(false);
        expect(
          yield* target.destination.upsertUnit(input).pipe(Effect.isFailure)
        ).toBeTruthy();
        expect(target.counts().companyCreates).toBe(1);
        target.search(true);
        expect(
          yield* target.destination.upsertUnit(input).pipe(Effect.isFailure)
        ).toBeTruthy();
        expect(target.counts().companyCreates).toBe(1);
      })
  );
});
