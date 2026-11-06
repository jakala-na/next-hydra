/* oxlint-disable anti-slop/no-conditional-empty-object-spread -- Schema.optionalKey fields must be omitted when absent, rather than supplied as undefined. */
import { createHash, randomUUID } from "node:crypto";

import {
  BusinessUnit,
  BusinessUnitMembership,
} from "@repo/commerce-b2b/domain/business-unit";
import type {
  BusinessUnitInput,
  BusinessUnitMembershipInput,
} from "@repo/commerce-b2b/domain/business-unit";
import type { Address } from "@repo/commerce-core/domain/address";
import { CommerceBusinessUnitId } from "@repo/commerce-core/domain/commerce-account";
import {
  VersionedKeyValueStore,
  VersionedStoreKey,
} from "@repo/versioned-store";
import { Effect, Option, Schema } from "effect";
import { DestinationError } from "migrate-sdk";
import type { Tracking } from "migrate-sdk";

import type { CatalogAdmin } from "../catalog/admin";
import { ShopifyCompanyCreateRejectedError } from "../catalog/admin";
import { RoleBinding, roleBindingKey } from "../company/role-binding";
import { provisioningStorage } from "./storage";

type Admin = CatalogAdmin<Tracking>;
const Resource = Schema.Struct({ id: Schema.NonEmptyString });
const Location = Schema.Struct({
  company: Schema.Struct({
    defaultRole: Schema.NullOr(Resource),
    externalId: Schema.NullOr(Schema.String),
    id: Schema.NonEmptyString,
  }),
  externalId: Schema.NullOr(Schema.String),
  id: Schema.NonEmptyString,
});
const locationFields =
  "id externalId company { id externalId defaultRole { id } }";
const Creation = Schema.Struct({
  attempt: Schema.optionalKey(Schema.String),
  key: Schema.NonEmptyString,
  nativeId: Schema.optionalKey(Schema.NonEmptyString),
  parentId: Schema.optionalKey(Schema.NonEmptyString),
});
const fail = () =>
  new DestinationError({
    message:
      "Shopify company setup is ambiguous or conflicts with source ownership. Reconcile native company/location records before retrying.",
  });
const decode = <S extends Schema.Top>(
  schema: S,
  value: Schema.Json | undefined
) => Schema.decodeEffect(schema)(value).pipe(Effect.mapError(fail));
const addressInput = (address: Address) => ({
  address1: address.addressLine1,
  address2: address.addressLine2 ?? null,
  city: address.city,
  countryCode: address.country,
  zip: address.postalCode,
  zoneCode: address.region ?? null,
});
export const makeBusinessUnitProvisioner = (admin: Admin) => {
  const readLocation = (id: string) =>
    admin
      .request(
        "read company location",
        `query ProvisioningLocation($id:ID!) { companyLocation(id:$id) { ${locationFields} } }`,
        { id }
      )
      .pipe(
        Effect.flatMap((data) => decode(Location, data.companyLocation)),
        Effect.flatMap((location) =>
          location.id === id ? Effect.succeed(location) : Effect.fail(fail())
        )
      );
  const readCustomer = (id: string) =>
    Effect.gen(function* () {
      const data = yield* admin.request(
        "read customer company contacts",
        `query ProvisioningCustomerContacts($id:ID!) { customer(id:$id) { id companyContactProfiles { id company { id } roleAssignments(first:250) { nodes { companyLocation { id } } pageInfo { hasNextPage } } } } }`,
        { id }
      );
      const customer = yield* decode(
        Schema.Struct({
          companyContactProfiles: Schema.Array(
            Schema.Struct({
              company: Resource,
              id: Schema.NonEmptyString,
              roleAssignments: Schema.Struct({
                nodes: Schema.Array(
                  Schema.Struct({ companyLocation: Resource })
                ),
                pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean }),
              }),
            })
          ),
          id: Schema.NonEmptyString,
        }),
        data.customer
      );
      if (customer.id !== id) {
        return yield* fail();
      }
      return customer;
    });
  return {
    addMembership: Effect.fn("Shopify.provisionMembership")(function* (
      input: BusinessUnitMembershipInput
    ) {
      const location = yield* readLocation(input.businessUnitId);
      const customer = yield* readCustomer(input.customerId);
      const contacts = customer.companyContactProfiles.filter(
        (contact) => contact.company.id === location.company.id
      );
      if (
        contacts.length > 1 ||
        contacts[0]?.roleAssignments.pageInfo.hasNextPage
      ) {
        return yield* fail();
      }
      let [contact] = contacts;
      if (!contact) {
        const linked = yield* admin.mutation(
          "companyAssignCustomerAsContact",
          `mutation ProvisioningContactAssign($companyId:ID!,$customerId:ID!) { companyAssignCustomerAsContact(companyId:$companyId,customerId:$customerId) { companyContact { id } userErrors { message } } }`,
          { companyId: location.company.id, customerId: input.customerId }
        );
        const created = yield* decode(Resource, linked.companyContact);
        contact = {
          company: { id: location.company.id },
          id: created.id,
          roleAssignments: { nodes: [], pageInfo: { hasNextPage: false } },
        };
      }
      if (
        !contact.roleAssignments.nodes.some(
          (assignment) => assignment.companyLocation.id === input.businessUnitId
        )
      ) {
        const role = location.company.defaultRole;
        if (!role) {
          return yield* fail();
        }
        yield* admin.mutation(
          "companyContactAssignRole",
          `mutation ProvisioningContactRole($contact:ID!,$location:ID!,$role:ID!) { companyContactAssignRole(companyContactId:$contact,companyLocationId:$location,companyContactRoleId:$role) { companyContactRoleAssignment { id } userErrors { message } } }`,
          { contact: contact.id, location: input.businessUnitId, role: role.id }
        );
      }
      const verified = yield* readCustomer(input.customerId);
      const matching = verified.companyContactProfiles.filter(
        (candidate) => candidate.company.id === location.company.id
      );
      const [confirmed] = matching;
      if (
        matching.length !== 1 ||
        !confirmed ||
        confirmed.roleAssignments.pageInfo.hasNextPage ||
        !confirmed.roleAssignments.nodes.some(
          (assignment) => assignment.companyLocation.id === input.businessUnitId
        )
      ) {
        return yield* fail();
      }
      return BusinessUnitMembership.make(input);
    }),
    readLocation,
    upsertUnit: Effect.fn("Shopify.provisionBusinessUnit")(
      function* (input: BusinessUnitInput) {
        const records = yield* VersionedKeyValueStore;
        const creationKey = VersionedStoreKey.make(
          `business-unit.${createHash("sha256").update(input.key).digest("hex")}`
        );
        const previous = yield* records.get(creationKey, Creation);
        if (
          Option.isSome(previous) &&
          (previous.value.value.key !== input.key ||
            previous.value.value.parentId !== input.parentId)
        ) {
          return yield* fail();
        }
        const parent = input.parentId
          ? yield* readLocation(input.parentId)
          : undefined;
        const response = yield* admin.request(
          "find provisioned location",
          `query ProvisioningLocations($query:String!) { companyLocations(first:2,query:$query) { nodes { ${locationFields} } pageInfo { hasNextPage } } }`,
          { query: `external_id:${JSON.stringify(input.key)}` }
        );
        const found = yield* decode(
          Schema.Struct({
            nodes: Schema.Array(Location),
            pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean }),
          }),
          response.companyLocations
        );
        let location =
          Option.isSome(previous) && previous.value.value.nativeId
            ? yield* readLocation(previous.value.value.nativeId)
            : found.nodes[0];
        if (
          found.pageInfo.hasNextPage ||
          found.nodes.length > 1 ||
          (location &&
            (location.externalId !== input.key ||
              (parent
                ? location.company.id !== parent.company.id
                : location.company.externalId !== input.key)))
        ) {
          return yield* fail();
        }
        if (location) {
          yield* admin.mutation(
            "companyLocationUpdate",
            `mutation ProvisioningLocationUpdate($id:ID!,$input:CompanyLocationUpdateInput!) { companyLocationUpdate(companyLocationId:$id,input:$input) { companyLocation { id } userErrors { message } } }`,
            { id: location.id, input: { name: input.label } }
          );
          for (const [kind, address] of [
            ["SHIPPING", input.shippingAddress],
            ["BILLING", input.billingAddress],
          ] as const) {
            if (address) {
              yield* admin.mutation(
                "companyLocationAssignAddress",
                `mutation ProvisioningLocationAddress($id:ID!,$address:CompanyAddressInput!,$types:[CompanyAddressType!]!) { companyLocationAssignAddress(locationId:$id,address:$address,addressTypes:$types) { addresses { countryCode } userErrors { message } } }`,
                {
                  address: addressInput(address),
                  id: location.id,
                  types: [kind],
                }
              );
            }
          }
        } else {
          // Reserve before the native create. An uncertain response may be recovered by key,
          // but must never cause a second create while Shopify search indexing catches up.
          if (Option.isSome(previous)) {
            return yield* fail();
          }
          const create = <A>(
            write: Effect.Effect<A, DestinationError, Tracking>
          ) =>
            Effect.gen(function* () {
              const attempt = randomUUID();
              yield* records.insert(creationKey, Creation, {
                attempt,
                key: input.key,
                ...(input.parentId ? { parentId: input.parentId } : {}),
              });
              return yield* write.pipe(
                Effect.tapError((error) =>
                  error.cause instanceof ShopifyCompanyCreateRejectedError
                    ? Effect.gen(function* () {
                        const reservation = yield* records.get(
                          creationKey,
                          Creation
                        );
                        if (
                          Option.isSome(reservation) &&
                          reservation.value.value.attempt === attempt
                        ) {
                          yield* records.remove(creationKey, reservation.value);
                        }
                      })
                    : Effect.void
                )
              );
            });
          const native = {
            externalId: input.key,
            name: input.label,
            ...(input.shippingAddress
              ? { shippingAddress: addressInput(input.shippingAddress) }
              : {}),
            ...(input.billingAddress
              ? { billingAddress: addressInput(input.billingAddress) }
              : {}),
          };
          if (parent) {
            const result = yield* create(
              admin.mutation(
                "companyLocationCreate",
                `mutation ProvisioningLocationCreate($companyId:ID!,$input:CompanyLocationInput!) { companyLocationCreate(companyId:$companyId,input:$input) { companyLocation { ${locationFields} } userErrors { message } } }`,
                { companyId: parent.company.id, input: native }
              )
            );
            location = yield* decode(Location, result.companyLocation);
          } else {
            // Recover an interrupted root-company creation before creating anything else.
            const lookup = yield* admin.request(
              "find provisioned company",
              `query ProvisioningCompanies($query:String!) { companies(first:2,query:$query) { nodes { id externalId } pageInfo { hasNextPage } } }`,
              { query: `external_id:${JSON.stringify(input.key)}` }
            );
            const companies = yield* decode(
              Schema.Struct({
                nodes: Schema.Array(
                  Schema.Struct({
                    externalId: Schema.NullOr(Schema.String),
                    id: Schema.NonEmptyString,
                  })
                ),
                pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean }),
              }),
              lookup.companies
            );
            const [company] = companies.nodes;
            if (
              companies.pageInfo.hasNextPage ||
              companies.nodes.length > 1 ||
              (company && company.externalId !== input.key)
            ) {
              return yield* fail();
            }
            if (company) {
              // Search indexing can lag a create. Do not manufacture a second location on an uncertain retry.
              return yield* fail();
            }
            const created = yield* create(
              admin.mutation(
                "companyCreate",
                `mutation ProvisioningCompanyCreate($input:CompanyCreateInput!) { companyCreate(input:$input) { company { id locations(first:2) { nodes { ${locationFields} } pageInfo { hasNextPage } } } userErrors { message } } }`,
                {
                  input: {
                    company: { externalId: input.key, name: input.label },
                    companyLocation: native,
                  },
                }
              )
            );
            const root = yield* decode(
              Schema.Struct({
                id: Schema.NonEmptyString,
                locations: Schema.Struct({
                  nodes: Schema.Array(Location),
                  pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean }),
                }),
              }),
              created.company
            );
            if (
              root.locations.pageInfo.hasNextPage ||
              root.locations.nodes.length !== 1
            ) {
              return yield* fail();
            }
            [location] = root.locations.nodes;
          }
        }
        if (
          !location ||
          location.externalId !== input.key ||
          (parent
            ? location.company.id !== parent.company.id
            : location.company.externalId !== input.key)
        ) {
          return yield* fail();
        }
        const reservation = yield* records.get(creationKey, Creation);
        const confirmed = {
          key: input.key,
          nativeId: location.id,
          ...(input.parentId ? { parentId: input.parentId } : {}),
        };
        if (Option.isSome(reservation)) {
          if (
            reservation.value.value.nativeId &&
            reservation.value.value.nativeId !== location.id
          ) {
            return yield* fail();
          }
          if (!reservation.value.value.nativeId) {
            yield* records.update(
              creationKey,
              Creation,
              reservation.value,
              confirmed
            );
          }
        } else {
          yield* records.insert(creationKey, Creation, confirmed);
        }
        if (!location.company.defaultRole) {
          return yield* fail();
        }
        const role = location.company.defaultRole;
        const companyId = location.company.id;
        yield* Effect.gen(function* () {
          const store = yield* VersionedKeyValueStore;
          const key = roleBindingKey(companyId);
          const current = yield* store.get(key, RoleBinding);
          if (Option.isSome(current)) {
            if (
              current.value.value.companyId !== companyId ||
              current.value.value.buyerRoleId !== role.id
            ) {
              return yield* fail();
            }
          } else {
            yield* store.insert(key, RoleBinding, {
              adminRoleIds: [],
              buyerRoleId: role.id,
              companyId,
            });
          }
        }).pipe(
          Effect.provide(provisioningStorage("identities", admin)),
          Effect.mapError(fail)
        );
        return BusinessUnit.make({
          ...input,
          businessUnitId: CommerceBusinessUnitId.make(location.id),
        });
      },
      Effect.provide(provisioningStorage("provisioning", admin)),
      Effect.mapError(fail)
    ),
  };
};
