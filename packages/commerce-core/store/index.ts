import { locales } from "@repo/i18n/config";
import { Schema } from "effect";

import { CurrencyCode } from "../domain/money";

export const CommerceLocale = Schema.Literals(locales).pipe(
  Schema.brand("CommerceLocale")
);
export type CommerceLocale = typeof CommerceLocale.Type;

/** Stable selling-context identity, independent of locale, currency and pricing group. */
export const StoreKey = Schema.NonEmptyString.pipe(Schema.brand("StoreKey"));
export type StoreKey = typeof StoreKey.Type;

/** The selected Store's current presentation and selling settings. */
export class Store extends Schema.Class<Store>("Store")({
  currency: CurrencyCode,
  locale: CommerceLocale,
  storeKey: StoreKey,
}) {}

export interface ConfiguredStore {
  readonly storeKey: StoreKey;
  readonly locale: CommerceLocale;
  readonly currency: CurrencyCode;
  readonly isDefault: boolean;
  readonly displayCode?: string | undefined;
  readonly displayName?: string | undefined;
}

export type StoreConfiguration = readonly ConfiguredStore[];

// Currency belongs to the selling context; it is not inferred from its locale.
export const storeConfiguration: StoreConfiguration = Schema.decodeSync(
  Schema.Array(
    Schema.Struct({
      ...Store.fields,
      displayCode: Schema.optional(Schema.NonEmptyString),
      displayName: Schema.optional(Schema.NonEmptyString),
      isDefault: Schema.Boolean,
    })
  )
)([
  {
    currency: "USD",
    displayCode: "US",
    displayName: "United States (English)",
    isDefault: true,
    locale: "en-US",
    storeKey: "default-store",
  },
  {
    currency: "GBP",
    displayCode: "GB",
    displayName: "United Kingdom (English)",
    isDefault: true,
    locale: "en-GB",
    storeKey: "de-fr-uk",
  },
  {
    currency: "EUR",
    displayCode: "ES",
    displayName: "Spain (Spanish)",
    isDefault: true,
    locale: "es-ES",
    storeKey: "default-store",
  },
  {
    currency: "EUR",
    displayCode: "FR",
    displayName: "France (French)",
    isDefault: true,
    locale: "fr-FR",
    storeKey: "de-fr-uk",
  },
  {
    currency: "EUR",
    displayCode: "DE",
    displayName: "Germany (German)",
    isDefault: true,
    locale: "de-DE",
    storeKey: "de-fr-uk",
  },
  {
    currency: "EUR",
    displayCode: "IT",
    displayName: "Italy (Italian)",
    isDefault: true,
    locale: "it-IT",
    storeKey: "default-store",
  },
  {
    currency: "EUR",
    displayCode: "PT",
    displayName: "Portugal (Portuguese)",
    isDefault: true,
    locale: "pt-PT",
    storeKey: "default-store",
  },
  {
    currency: "EUR",
    displayCode: "NL",
    displayName: "Netherlands (Dutch)",
    isDefault: true,
    locale: "nl-NL",
    storeKey: "default-store",
  },
]);

export const validateStoreConfiguration = (
  configuration: StoreConfiguration
): void => {
  const selections = new Set<string>();
  const defaults = new Map<CommerceLocale, number>();
  for (const store of configuration) {
    const selection = `${store.storeKey}/${store.locale}`;
    if (selections.has(selection)) {
      throw new Error(`Duplicate Store mapping for ${selection}`);
    }
    selections.add(selection);
    defaults.set(
      store.locale,
      (defaults.get(store.locale) ?? 0) + Number(store.isDefault)
    );
  }
  for (const [locale, count] of defaults) {
    if (count !== 1) {
      throw new Error(
        `Exactly one default Store is required for locale ${locale}`
      );
    }
  }
};

validateStoreConfiguration(storeConfiguration);

export interface StoreSelection {
  readonly locale: CommerceLocale;
  readonly selectedStoreKey?: StoreKey;
}

export const resolveStore = (
  selection: StoreSelection,
  configuration: StoreConfiguration = storeConfiguration
): Store => {
  validateStoreConfiguration(configuration);
  const eligibleStores = configuration.filter(
    ({ locale }) => locale === selection.locale
  );
  const selectedStore =
    selection.selectedStoreKey === undefined
      ? undefined
      : eligibleStores.find(
          ({ storeKey }) => storeKey === selection.selectedStoreKey
        );
  const resolvedStore =
    selectedStore ?? eligibleStores.find(({ isDefault }) => isDefault);

  if (resolvedStore === undefined) {
    throw new Error(
      `A default Store is not configured for locale ${selection.locale}`
    );
  }

  return new Store({
    currency: resolvedStore.currency,
    locale: resolvedStore.locale,
    storeKey: resolvedStore.storeKey,
  });
};
