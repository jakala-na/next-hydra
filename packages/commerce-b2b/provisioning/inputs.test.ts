import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { CommerceBusinessUnitKey } from "@repo/commerce-core/domain/commerce-account";
import { Effect, Schema } from "effect";

import { BusinessUnit, BusinessUnitInput } from "../domain/business-unit";
import {
  loadBusinessUnitProvisioningInputs,
  validateBusinessUnitProvisioningInputs,
} from "./inputs";
import { BusinessUnitSourceInput } from "./source-inputs";

const directory = import.meta.dirname;
const stores = ["earthworks-store", "warehouse-store"];

describe("Domain provisioning", () => {
  it.effect(
    "loads independent files, validates references and orders parents before children",
    () =>
      Effect.gen(function* () {
        const input = yield* loadBusinessUnitProvisioningInputs(
          directory,
          stores
        );
        const keys = input.businessUnits.map(({ key }) => key);
        expect(
          keys.indexOf(CommerceBusinessUnitKey.make("earthworks"))
        ).toBeLessThan(
          keys.indexOf(CommerceBusinessUnitKey.make("earthworks-service"))
        );
        expect(input.memberships).toHaveLength(4);
        expect(input.permissionGrants).toHaveLength(2);
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect(
    "rejects unknown references, hierarchy cycles and Admin grants in a storefront profile",
    () =>
      Effect.gen(function* () {
        const input = yield* loadBusinessUnitProvisioningInputs(
          directory,
          stores
        );
        const cycle = Schema.decodeUnknownSync(
          Schema.Array(BusinessUnitSourceInput)
        )([
          {
            key: "earthworks",
            label: "A",
            parentKey: "earthworks",
            storeKeys: ["earthworks-store"],
          },
        ]);
        expect(
          yield* validateBusinessUnitProvisioningInputs(
            { ...input, businessUnits: cycle },
            stores
          ).pipe(Effect.isFailure)
        ).toBeTruthy();
        expect(
          yield* validateBusinessUnitProvisioningInputs(input, [
            "unconfigured-store",
          ]).pipe(Effect.isFailure)
        ).toBeTruthy();
        const [grant] = input.permissionGrants;
        if (!grant) {
          return yield* Effect.die("Missing grant fixture");
        }
        expect(
          yield* validateBusinessUnitProvisioningInputs(
            {
              ...input,
              permissionGrants: [
                { ...grant, scope: { ...grant.scope, type: "organization" } },
              ],
            },
            stores
          ).pipe(Effect.isFailure)
        ).toBeTruthy();
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it("keeps domain IDs out of creation inputs and source keys out of resolved entity references", () => {
    const details = {
      key: "Unit / A",
      label: "Warehouse",
      storeKeys: ["default-store"],
    };
    const input = Schema.decodeUnknownSync(BusinessUnitInput)(details);
    expect(input).not.toHaveProperty("businessUnitId");
    for (const id of [
      "gid://shopify/CompanyLocation/42",
      "commercetools-business-unit-uuid",
    ]) {
      expect(
        Schema.decodeUnknownSync(BusinessUnit)({ ...input, businessUnitId: id })
          .businessUnitId
      ).toBe(id);
    }
    expect(() =>
      Schema.decodeUnknownSync(BusinessUnitInput)(
        { ...details, parentKey: "source-key" },
        { onExcessProperty: "error" }
      )
    ).toThrow(/Expected|Unexpected/u);
    expect(() =>
      Schema.decodeUnknownSync(BusinessUnitSourceInput)(
        {
          ...details,
          shippingAddress: {
            addressLine1: "10 Main Street",
            city: "Chicago",
            country: "US",
            postalCode: "60601",
            streetNumber: "10",
          },
        },
        { onExcessProperty: "error" }
      )
    ).toThrow(/Expected|Unexpected/u);
  });
});
