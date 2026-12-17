import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { CommerceBusinessUnitKey } from "@repo/commerce-core/domain/commerce-account";
import { Effect, Schema } from "effect";

import { BusinessUnit, BusinessUnitInput } from "../domain/business-unit";
import {
  loadBusinessUnitProvisioningInputs,
  validateBusinessUnitProvisioningInputs,
} from "./inputs";
import {
  BusinessUnitMembershipSourceInput,
  BusinessUnitSourceInput,
} from "./source-inputs";

const directory = import.meta.dirname;
const stores = ["earthworks-store", "warehouse-store", "france-store"];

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
        expect(input.memberships).toHaveLength(6);
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("rejects unknown Store references and hierarchy cycles", () =>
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
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it("requires distinct role keys for a membership", () => {
    const membership = { businessUnitKey: "unit", customerKey: "member" };
    const decode = Schema.decodeUnknownOption(
      BusinessUnitMembershipSourceInput
    );
    expect(decode({ ...membership, roles: [] })._tag).toBe("None");
    expect(decode({ ...membership, roles: ["buyer", "buyer"] })._tag).toBe(
      "None"
    );
    expect(decode({ ...membership, roles: ["buyer"] })._tag).toBe("Some");
  });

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
