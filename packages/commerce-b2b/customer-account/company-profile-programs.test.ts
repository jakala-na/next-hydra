import { describe, expect, it } from "@effect/vitest";
import { PermissionAdapter } from "@repo/auth-contract/permissions";
import { CountryCode } from "@repo/commerce-core/domain/address";
import {
  CommerceBusinessUnitId,
  CommerceBusinessUnitKey,
  CommerceCustomerId,
} from "@repo/commerce-core/domain/commerce-account";
import {
  AuthUserId,
  B2CPurchasingPrincipal,
  CustomerCommercePrincipal,
} from "@repo/commerce-core/domain/commerce-request-context";
import {
  CompanyProfile,
  CompanyProfileRevision,
  SaveCompanyProfileInput,
} from "@repo/commerce-core/domain/company-profile";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { CompanyProfiles } from "@repo/commerce-core/services/company-profiles";
import { CommerceLocale, Store, StoreKey } from "@repo/commerce-core/store";
import { Effect, Layer, Schema } from "effect";

import {
  getCompanyProfile,
  saveCompanyProfile,
} from "./company-profile-programs";

const principal = new CustomerCommercePrincipal({
  authUserId: AuthUserId.make("user-1"),
  businessUnitId: CommerceBusinessUnitId.make("company-1"),
  businessUnitKey: CommerceBusinessUnitKey.make("company-one"),
  customerId: CommerceCustomerId.make("customer-1"),
  roles: ["buyer"],
});
const address = {
  addressLine1: "1 Main Street",
  city: "London",
  country: CountryCode.make("GB"),
  postalCode: "SW1A 1AA",
};
const profile = new CompanyProfile({
  billingAddress: address,
  businessUnitId: principal.businessUnitId,
  companyName: "Equipment",
  name: "Warehouse",
  revision: CompanyProfileRevision.make("revision-1"),
  shippingAddress: address,
});
const input: SaveCompanyProfileInput = {
  billingAddress: address,
  name: "New warehouse",
  phone: "",
  revision: profile.revision,
  shippingAddress: address,
};
const permissionAdapter = (allowed: boolean) =>
  Layer.succeed(PermissionAdapter, {
    has: (scope, permission) =>
      Effect.succeed(
        allowed &&
          scope.authUserId === principal.authUserId &&
          scope.scope.type === "business-unit" &&
          scope.scope.id === principal.businessUnitId &&
          permission === "company.profile.update"
      ),
  });
const context = (buyer: CustomerCommercePrincipal | B2CPurchasingPrincipal) =>
  Layer.succeed(CommerceContext, {
    customerPrincipal: () => Effect.succeed(buyer),
    customerProfile: () => Effect.die("Not used"),
    principal: buyer,
    store: new Store({
      currency: "USD",
      locale: CommerceLocale.make("en-US"),
      storeKey: StoreKey.make("default-store"),
    }),
  });

describe("company profile programs", () => {
  it.effect(
    "uses the selected company and profile permission without requiring an admin role",
    () =>
      Effect.gen(function* () {
        const calls: string[] = [];
        const adapter = Layer.succeed(CompanyProfiles, {
          get: (scope) => {
            calls.push(scope.businessUnitId);
            return Effect.succeed(profile);
          },
          save: (scope, value) => {
            calls.push(scope.businessUnitId);
            return Effect.succeed(
              new CompanyProfile({
                billingAddress: profile.billingAddress,
                businessUnitId: profile.businessUnitId,
                companyName: profile.companyName,
                name: value.name,
                phone: profile.phone,
                revision: profile.revision,
                shippingAddress: profile.shippingAddress,
              })
            );
          },
        });
        yield* Effect.gen(function* () {
          expect((yield* getCompanyProfile()).name).toBe("Warehouse");
          expect((yield* saveCompanyProfile(input)).name).toBe("New warehouse");
        }).pipe(
          Effect.provide(
            Layer.mergeAll(context(principal), adapter, permissionAdapter(true))
          )
        );
        expect(calls).toEqual(["company-1", "company-1"]);
      })
  );
  it.effect(
    "rejects edits without permission and B2C access without reaching the adapter",
    () =>
      Effect.gen(function* () {
        const adapter = Layer.succeed(CompanyProfiles, {
          get: () => Effect.die("Unexpected read"),
          save: () => Effect.die("Unexpected mutation"),
        });
        const denied = yield* saveCompanyProfile(input).pipe(
          Effect.flip,
          Effect.provide(
            Layer.mergeAll(
              permissionAdapter(false),
              context(
                new CustomerCommercePrincipal({
                  authUserId: principal.authUserId,
                  businessUnitId: principal.businessUnitId,
                  businessUnitKey: principal.businessUnitKey,
                  customerId: principal.customerId,
                  roles: ["admin", "buyer"],
                })
              ),
              adapter
            )
          )
        );
        expect(denied._tag).toBe("CompanyProfileForbidden");
        const personal = new B2CPurchasingPrincipal({
          authUserId: principal.authUserId,
          customerId: principal.customerId,
        });
        const absent = yield* getCompanyProfile().pipe(
          Effect.flip,
          Effect.provide(Layer.merge(context(personal), adapter))
        );
        expect(absent._tag).toBe("CommerceRequestContextNotFound");
      })
  );

  it("decodes nested form addresses, requires an explicit country and discards submitted company selectors", () => {
    const data = new FormData();
    data.set("name", input.name);
    data.set("phone", "");
    data.set("revision", input.revision);
    data.set("businessUnitId", "other-company");
    for (const kind of ["shippingAddress", "billingAddress"]) {
      for (const [key, value] of Object.entries(address)) {
        data.set(`${kind}[${key}]`, value);
      }
    }
    const schema = Schema.fromFormData(SaveCompanyProfileInput);
    const decoded = Schema.decodeUnknownSync(schema)(data);
    expect(decoded).toEqual(input);
    data.set("shippingAddress[country]", "");
    expect(() => Schema.decodeUnknownSync(schema)(data)).toThrow(/country/u);
  });
});
