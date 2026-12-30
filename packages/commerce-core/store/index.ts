import { localeTagPattern, localization } from "@repo/site-config";
import { Schema } from "effect";

import { CurrencyCode } from "../domain/money";

export const CommerceLocale = Schema.String.check(
  Schema.isPattern(localeTagPattern)
).pipe(Schema.brand("CommerceLocale"));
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
  readonly tenants?: readonly string[] | undefined;
  readonly orderLinkOrigin?: string | undefined;
  readonly storeKey: StoreKey;
  readonly locale: CommerceLocale;
  readonly currency: CurrencyCode;
  readonly isDefault: boolean;
  readonly country?: string | undefined;
  readonly displayCode?: string | undefined;
  readonly displayName?: string | undefined;
}

export type StoreConfiguration = readonly ConfiguredStore[];

// Currency belongs to the selling context; it is not inferred from its locale.
export const storeConfiguration: StoreConfiguration = Schema.decodeSync(
  Schema.Array(
    Schema.Struct({
      ...Store.fields,
      orderLinkOrigin: Schema.optional(Schema.NonEmptyString),
      tenants: Schema.optional(Schema.Array(Schema.NonEmptyString)),
      country: Schema.optional(Schema.NonEmptyString),
      displayCode: Schema.optional(Schema.NonEmptyString),
      displayName: Schema.optional(Schema.NonEmptyString),
      isDefault: Schema.Boolean,
    })
  )
)(localization.storefronts);

export const validateStoreConfiguration = (
  configuration: readonly {
    storeKey: string;
    locale: string;
    isDefault: boolean;
  }[]
): void => {
  const selections = new Set<string>();
  const defaults = new Map<string, number>();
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

/** Only advertise locales that this tenant can actually open. */
export function storesForTenant(
  tenant: string | undefined,
  configuration: StoreConfiguration = storeConfiguration
): StoreConfiguration {
  return tenant === undefined
    ? configuration.filter((store) => store.isDefault)
    : configuration
        .filter((store) => store.tenants?.includes(tenant))
        .map((store) => ({ ...store, isDefault: true }));
}

export interface StoreSelection {
  readonly locale: CommerceLocale;
  readonly selectedStoreKey?: StoreKey;
  readonly tenant?: string;
}

export const resolveStore = (
  selection: StoreSelection,
  configuration: StoreConfiguration = storeConfiguration
): Store => {
  validateStoreConfiguration(configuration);
  const eligibleStores = configuration.filter(
    ({ locale }) => locale === selection.locale
  );
  if (selection.tenant !== undefined) {
    const { tenant } = selection;
    const matches = eligibleStores.filter((store) =>
      store.tenants?.includes(tenant)
    );
    const [match] = matches;
    if (
      !match ||
      matches.length !== 1 ||
      (selection.selectedStoreKey !== undefined &&
        selection.selectedStoreKey !== match.storeKey)
    ) {
      throw new Error(
        `Expected one matching Store for tenant ${tenant} and locale ${selection.locale}`
      );
    }
    return new Store({
      currency: match.currency,
      locale: match.locale,
      storeKey: match.storeKey,
    });
  }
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
