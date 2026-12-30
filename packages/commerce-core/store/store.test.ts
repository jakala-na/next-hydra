import { describe, expect, it } from "vitest";

import { CurrencyCode } from "../domain/money";
import {
  CommerceLocale,
  resolveStore,
  storeConfiguration,
  storesForTenant,
  StoreKey,
  validateStoreConfiguration,
} from "./index";
import type { StoreConfiguration } from "./index";

const enUs = CommerceLocale.make("en-US");
const selectableStores = [
  {
    currency: CurrencyCode.make("USD"),
    isDefault: true,
    locale: enUs,
    storeKey: StoreKey.make("default-store"),
  },
  {
    currency: CurrencyCode.make("EUR"),
    isDefault: false,
    locale: enUs,
    storeKey: StoreKey.make("wholesale-store"),
  },
  {
    currency: CurrencyCode.make("GBP"),
    isDefault: true,
    locale: CommerceLocale.make("en-GB"),
    storeKey: StoreKey.make("europe-store"),
  },
] as const satisfies StoreConfiguration;

describe(resolveStore, () => {
  it("resolves the locale's configured default Store", () => {
    for (const { locale, currency, storeKey } of storeConfiguration.filter(
      ({ isDefault }) => isDefault
    )) {
      expect(resolveStore({ locale })).toEqual({ currency, locale, storeKey });
    }
  });

  it("resolves an explicitly selected eligible Store", () => {
    const store = resolveStore(
      {
        locale: enUs,
        selectedStoreKey: StoreKey.make("wholesale-store"),
      },
      selectableStores
    );

    expect(store).toEqual({
      currency: "EUR",
      locale: "en-US",
      storeKey: "wholesale-store",
    });
  });

  it("falls back when a configured Store is not eligible for the locale", () => {
    const store = resolveStore(
      {
        locale: enUs,
        selectedStoreKey: StoreKey.make("europe-store"),
      },
      selectableStores
    );

    expect(store.storeKey).toBe("default-store");
  });

  it("falls back when a selected Store is not configured", () => {
    const store = resolveStore(
      {
        locale: enUs,
        selectedStoreKey: StoreKey.make("tampered-store"),
      },
      selectableStores
    );

    expect(store.storeKey).toBe("default-store");
  });
});

describe(validateStoreConfiguration, () => {
  it("rejects duplicate Store and locale combinations", () => {
    expect(() => {
      validateStoreConfiguration([...selectableStores, ...selectableStores]);
    }).toThrow("Duplicate Store mapping");
  });

  it("requires one explicit default Store for every configured locale", () => {
    expect(() => {
      validateStoreConfiguration(
        selectableStores.map((store) => ({ ...store, isDefault: true }))
      );
    }).toThrow("Exactly one default Store");
    expect(() => {
      validateStoreConfiguration(
        selectableStores.map((store) => ({ ...store, isDefault: false }))
      );
    }).toThrow("Exactly one default Store");
  });
});

describe("tenant Store selection", () => {
  const stores = [
    { ...selectableStores[0], tenants: ["atlas", "boreal"] },
    { ...selectableStores[1], tenants: ["summit"] },
    { ...selectableStores[2], tenants: ["atlas"] },
  ] as const;
  it("allows shared Stores and independent selling contexts within a locale", () => {
    const atlas = resolveStore({ locale: enUs, tenant: "atlas" }, stores);
    expect(resolveStore({ locale: enUs, tenant: "boreal" }, stores)).toEqual(
      atlas
    );
    expect(
      resolveStore({ locale: enUs, tenant: "summit" }, stores).storeKey
    ).toBe(stores[1].storeKey);
    expect(
      resolveStore({ locale: stores[2].locale, tenant: "atlas" }, stores)
        .storeKey
    ).toBe(stores[2].storeKey);
  });
  it("offers only mapped locales, including a tenant's non-default Store", () => {
    expect(storesForTenant("summit", stores)).toEqual([
      { ...stores[1], isDefault: true },
    ]);
    expect(storesForTenant("atlas", stores)).toEqual([stores[0], stores[2]]);
    expect(storesForTenant("unmapped", stores)).toEqual([]);
  });
  it("rejects missing, ambiguous and conflicting mappings", () => {
    expect(() =>
      resolveStore({ locale: enUs, tenant: "absent" }, stores)
    ).toThrow("Expected one matching Store");
    expect(() =>
      resolveStore({ locale: stores[2].locale, tenant: "boreal" }, stores)
    ).toThrow("Expected one matching Store");
    expect(() =>
      resolveStore(
        { locale: enUs, tenant: "atlas", selectedStoreKey: stores[1].storeKey },
        stores
      )
    ).toThrow("Expected one matching Store");
    expect(() =>
      resolveStore({ locale: enUs, tenant: "atlas" }, [
        stores[0],
        { ...stores[1], tenants: ["atlas"] },
      ])
    ).toThrow("Expected one matching Store");
  });
});
