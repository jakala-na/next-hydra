import type {
  BusinessUnitUpdateAction,
  ByProjectKeyRequestBuilder,
} from "@commercetools/platform-sdk";
import {
  BusinessUnit,
  BusinessUnitMembership,
} from "@repo/commerce-b2b/domain/business-unit";
import type {
  BusinessUnitInput,
  BusinessUnitMembershipInput,
} from "@repo/commerce-b2b/domain/business-unit";
import { CommerceBusinessUnitId } from "@repo/commerce-core/domain/commerce-account";
import { Effect } from "effect";
import { DestinationError } from "migrate-sdk";

import { recordCatalogChange } from "../catalog/journal";
import { decodeResourceError } from "../cli/project-provisioning/error-details";

const fail = (cause?: unknown) => {
  const { status, detail } = decodeResourceError(cause);
  const suffix = status === undefined ? "" : ` (HTTP ${status})`;
  return new DestinationError({
    message: detail
      ? `Commercetools company setup failed${suffix} — ${detail}`
      : `Commercetools company setup failed${suffix}. Check source keys, hierarchy, Stores, native roles and identity conflicts.`,
  });
};
const request = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ catch: fail, try: run });
export const makeBusinessUnitProvisioner = (
  client: Effect.Effect<ByProjectKeyRequestBuilder, DestinationError>
) => ({
  addMembership: Effect.fn("Commercetools.provisionMembership")(function* (
    input: BusinessUnitMembershipInput,
    roles: readonly [string, ...string[]]
  ) {
    if (roles.length > 5) {
      return yield* new DestinationError({
        message:
          "A commercetools membership supports at most five Associate Roles.",
      });
    }
    const api = yield* client;
    const unit = (yield* request(
      async () =>
        await api
          .businessUnits()
          .withId({ ID: input.businessUnitId })
          .get()
          .execute()
    )).body;
    if (unit.id !== input.businessUnitId) {
      return yield* fail();
    }
    const existing = unit.associates.find(
      ({ customer }) => customer.id === input.customerId
    );
    const rolesMatch = (associate: typeof existing) =>
      associate?.associateRoleAssignments.length === roles.length &&
      associate.associateRoleAssignments.every(({ associateRole }) =>
        roles.includes(associateRole.key)
      );
    if (!rolesMatch(existing)) {
      for (const key of roles) {
        yield* Effect.tryPromise({
          catch: () =>
            new DestinationError({
              message: `Could not read commercetools Associate Role ${key}. Check its key and the provisioning client's access.`,
            }),
          try: async () =>
            await api.associateRoles().withKey({ key }).get().execute(),
        });
      }
      const saved = (yield* request(
        async () =>
          await api
            .businessUnits()
            .withId({ ID: unit.id })
            .post({
              body: {
                actions: [
                  {
                    action: existing ? "changeAssociate" : "addAssociate",
                    associate: {
                      associateRoleAssignments: roles.map((key) => ({
                        associateRole: { key, typeId: "associate-role" },
                        inheritance:
                          existing?.associateRoleAssignments.find(
                            ({ associateRole }) => associateRole.key === key
                          )?.inheritance ?? "Disabled",
                      })),
                      customer: { id: input.customerId, typeId: "customer" },
                    },
                  },
                ],
                version: unit.version,
              },
            })
            .execute()
      )).body;
      yield* recordCatalogChange("business-unit.associate", saved);
      if (
        saved.id !== input.businessUnitId ||
        !rolesMatch(
          saved.associates.find(
            ({ customer }) => customer.id === input.customerId
          )
        )
      ) {
        return yield* fail();
      }
    }
    return BusinessUnitMembership.make(input);
  }),
  upsertUnit: Effect.fn("Commercetools.provisionBusinessUnit")(function* (
    input: BusinessUnitInput
  ) {
    const api = yield* client;
    for (const key of input.storeKeys) {
      const stores = (yield* request(
        async () =>
          await api
            .stores()
            .get({
              queryArgs: { limit: 2, where: `key=${JSON.stringify(key)}` },
            })
            .execute()
      )).body.results;
      if (stores.length !== 1) {
        return yield* new DestinationError({
          message: `Expected one provisioned Store for ${key}. Check the Store migration before provisioning Business Units.`,
        });
      }
    }
    const found = (yield* request(
      async () =>
        await api
          .businessUnits()
          .get({
            queryArgs: { limit: 2, where: `key=${JSON.stringify(input.key)}` },
          })
          .execute()
    )).body.results;
    let [unit] = found;
    const { parentId } = input;
    const parent = parentId
      ? (yield* request(
          async () =>
            await api.businessUnits().withId({ ID: parentId }).get().execute()
        )).body
      : undefined;
    if (
      found.length > 1 ||
      (unit && (unit.key !== input.key || unit.parentUnit?.key !== parent?.key))
    ) {
      return yield* fail();
    }
    const addresses = [input.shippingAddress, input.billingAddress].flatMap(
      (address) =>
        address
          ? [
              {
                additionalStreetInfo: address.addressLine2,
                city: address.city,
                country: address.country,
                postalCode: address.postalCode,
                region: address.region,
                streetName: address.addressLine1,
              },
            ]
          : []
    );
    const billingIndex = input.shippingAddress ? 1 : 0;
    if (unit) {
      const actions: BusinessUnitUpdateAction[] = [];
      if (unit.name !== input.label) {
        actions.push({ action: "changeName", name: input.label });
      }
      const stores = new Set((unit.stores ?? []).map(({ key }) => key));
      if (
        unit.storeMode !== "Explicit" ||
        stores.size !== input.storeKeys.length ||
        input.storeKeys.some((key) => !stores.has(key))
      ) {
        actions.push({
          action: "setStoreMode",
          storeMode: "Explicit",
          stores: input.storeKeys.map((key) => ({ key, typeId: "store" })),
        });
      }
      for (const kind of ["shipping", "billing"] as const) {
        const address =
          kind === "shipping" ? input.shippingAddress : input.billingAddress;
        if (!address) {
          continue;
        }
        const id =
          kind === "shipping"
            ? unit.defaultShippingAddressId
            : unit.defaultBillingAddressId;
        const prior = unit.addresses.find((item) => item.id === id);
        const native = {
          additionalStreetInfo: address.addressLine2,
          city: address.city,
          country: address.country,
          key: `provision-${kind}`,
          postalCode: address.postalCode,
          region: address.region,
          streetName: address.addressLine1,
        };
        const reference = prior?.id
          ? { addressId: prior.id }
          : { addressKey: native.key };
        actions.push(
          prior?.id
            ? { action: "changeAddress", address: native, addressId: prior.id }
            : { action: "addAddress", address: native },
          kind === "shipping"
            ? { action: "addShippingAddressId", ...reference }
            : { action: "addBillingAddressId", ...reference },
          kind === "shipping"
            ? { action: "setDefaultShippingAddress", ...reference }
            : { action: "setDefaultBillingAddress", ...reference }
        );
      }
      if (actions.length) {
        const current = unit;
        unit = (yield* request(
          async () =>
            await api
              .businessUnits()
              .withId({ ID: current.id })
              .post({ body: { actions, version: current.version } })
              .execute()
        )).body;
        yield* recordCatalogChange("business-unit.update", unit);
      }
    } else {
      const common = {
        addresses,
        associateMode: "Explicit" as const,
        billingAddresses: input.billingAddress ? [billingIndex] : [],
        defaultBillingAddress: input.billingAddress ? billingIndex : undefined,
        defaultShippingAddress: input.shippingAddress ? 0 : undefined,
        key: input.key,
        name: input.label,
        shippingAddresses: input.shippingAddress ? [0] : [],
        status: "Active" as const,
        storeMode: "Explicit" as const,
        stores: input.storeKeys.map((key) => ({
          key,
          typeId: "store" as const,
        })),
      };
      unit = (yield* request(
        async () =>
          await api
            .businessUnits()
            .post({
              body: parent
                ? {
                    ...common,
                    approvalRuleMode: "Explicit",
                    parentUnit: { key: parent.key, typeId: "business-unit" },
                    unitType: "Division",
                  }
                : { ...common, unitType: "Company" },
            })
            .execute()
      )).body;
      yield* recordCatalogChange("business-unit.create", unit);
    }
    if (unit.key !== input.key) {
      return yield* fail();
    }
    return BusinessUnit.make({
      ...input,
      businessUnitId: CommerceBusinessUnitId.make(unit.id),
    });
  }),
});
