import type {
  ByProjectKeyRequestBuilder,
  Category,
  CategoryUpdateAction,
  LocalizedString,
  Price,
  Product,
  ProductUpdateAction,
  StandalonePrice,
  StandalonePriceDraft,
  Store,
  StoreDraft,
} from "@commercetools/platform-sdk";
import type { StorefrontConfig } from "@repo/site-config";
import { Effect } from "effect";
import { DestinationError } from "migrate-sdk";

import { findProjectStore } from "../catalog/project-setup";
import { projectLocaleActions } from "../cli/project-provisioning/administration-live";
import { decodeResourceError } from "../cli/project-provisioning/error-details";

export interface StorefrontOptions {
  readonly sourceStore: string;
  readonly store: string;
  readonly copyLocale: readonly string[];
  readonly pricePercent?: number;
  readonly apply: boolean;
}

const fail = (message: string) => new DestinationError({ message });
const request = <A>(operation: string, run: () => Promise<{ body: A }>) =>
  Effect.tryPromise({
    try: async () => {
      const { body } = await run();
      return body;
    },
    catch: (cause) => {
      const { status, detail } = decodeResourceError(cause);
      return fail(
        `${operation} failed (${status ?? "request"}). ${detail ?? "Check bootstrap access and retry."}`
      );
    },
  });

export function storeDraft(
  source: Pick<
    Store,
    "distributionChannels" | "supplyChannels" | "productSelections"
  >,
  markets: readonly StorefrontConfig[]
): StoreDraft {
  const [first] = markets;
  if (
    !first ||
    markets.some(
      (m) => m.storeKey !== first.storeKey || m.currency !== first.currency
    )
  ) {
    throw new Error("Select one configured Store with a single currency.");
  }
  if (
    source.distributionChannels.length !== 1 ||
    !source.supplyChannels.length
  ) {
    throw new Error(
      "Source Store needs one distribution channel and at least one warehouse."
    );
  }
  const productSelections = source.productSelections
    .filter((row) => row.active)
    .map(({ productSelection: { id } }) => ({
      active: true,
      productSelection: { id, typeId: "product-selection" as const },
    }));
  if (!productSelections.length) {
    throw new Error("Source Store needs an active Product Selection.");
  }
  return {
    key: first.storeKey,
    name: Object.fromEntries(
      markets.map((m) => [m.locale, m.displayName ?? m.storeKey])
    ),
    languages: markets.map((m) => m.locale),
    countries: [...new Set(markets.map((m) => m.country))].map((code) => ({
      code,
    })),
    distributionChannels: source.distributionChannels.map(({ id }) => ({
      typeId: "channel",
      id,
    })),
    supplyChannels: source.supplyChannels.map(({ id }) => ({
      typeId: "channel",
      id,
    })),
    productSelections,
  };
}

function compatible(existing: Store, planned: StoreDraft) {
  const same = (a: string[], b: string[]) =>
    a.length === b.length && a.every((id) => b.includes(id));
  return (
    same(
      existing.distributionChannels.map((c) => c.id),
      planned.distributionChannels?.map((c) => c.id ?? "") ?? []
    ) &&
    same(
      existing.supplyChannels.map((c) => c.id),
      planned.supplyChannels?.map((c) => c.id ?? "") ?? []
    ) &&
    same(
      existing.productSelections
        .filter((s) => s.active)
        .map((s) => s.productSelection.id),
      planned.productSelections?.map((s) => s.productSelection.id ?? "") ?? []
    ) &&
    (!existing.languages.length ||
      planned.languages?.every((l) => existing.languages.includes(l))) &&
    (!existing.countries.length ||
      planned.countries?.every((c) =>
        existing.countries.some((row) => row.code === c.code)
      ))
  );
}

export function localizedFields(
  current: Pick<Category, "name" | "slug" | "description">,
  copies: ReadonlyMap<string, string>
) {
  function fill(field: LocalizedString | undefined, required: boolean) {
    const values = { ...field };
    let changed = false;
    for (const [to, from] of copies) {
      if (values[to] !== undefined) {
        continue;
      }
      const value = field?.[from];
      if (!value) {
        if (required) {
          throw new Error(`Missing source translation ${from} for ${to}.`);
        }
        continue;
      }
      values[to] = value;
      changed = true;
    }
    return changed ? values : undefined;
  }
  const name = fill(current.name, true);
  const slug = fill(current.slug, true);
  const description = fill(current.description, false);
  return [
    ...(name ? [{ action: "changeName" as const, name }] : []),
    ...(slug ? [{ action: "changeSlug" as const, slug }] : []),
    ...(description
      ? [{ action: "setDescription" as const, description }]
      : []),
  ];
}

type BasePrice = Pick<
  Price,
  | "channel"
  | "country"
  | "customerGroup"
  | "validFrom"
  | "validUntil"
  | "recurrencePolicy"
  | "value"
> & { active?: boolean };

export function missingPrice(
  prices: readonly BasePrice[],
  channel: string,
  from: string,
  to: string,
  percent: number
) {
  const base = prices.filter(
    (p) =>
      p.channel?.id === channel &&
      !p.country &&
      !p.customerGroup &&
      !p.validFrom &&
      !p.validUntil &&
      !p.recurrencePolicy
  );
  const existing = base.find((p) => p.value.currencyCode === to);
  if (existing) {
    if (existing.active === false) {
      throw new Error(
        `Inactive ${to} base price. Review it before provisioning.`
      );
    }
    return;
  }
  const candidates = base.filter(
    (p) => p.value.currencyCode === from && p.active !== false
  );
  const [source] = candidates;
  if (
    candidates.length !== 1 ||
    source?.value.type !== "centPrecision" ||
    source.value.fractionDigits !== 2 ||
    new Intl.NumberFormat("en", {
      style: "currency",
      currency: to,
    }).resolvedOptions().maximumFractionDigits !== 2
  ) {
    throw new Error(
      `Expected one active ${from} base price and two-decimal currencies.`
    );
  }
  const amount = source.value.centAmount * percent;
  if (
    !Number.isSafeInteger(amount) ||
    amount < 0 ||
    !Number.isSafeInteger(percent) ||
    percent <= 0
  ) {
    throw new Error("Invalid demo price or multiplier.");
  }
  return {
    channel: { typeId: "channel" as const, id: channel },
    value: { centAmount: Math.round(amount / 100), currencyCode: to },
  };
}

// A bounded snapshot keeps every check ahead of the first mutation. Never partially copy a large catalog.
const limit = 500;
function complete<T>(
  response: { results: T[]; total?: number },
  label: string
) {
  if (response.total !== response.results.length) {
    throw new Error(
      `Expected a complete ${label} snapshot (maximum ${limit}).`
    );
  }
  return response.results;
}

interface CatalogContext {
  source: Store;
  origin: StorefrontConfig;
  destination: StorefrontConfig;
  channelId: string;
  copies: ReadonlyMap<string, string>;
  options: StorefrontOptions;
}
const planCatalog = Effect.fn("Commercetools.planStorefrontCatalog")(function* (
  api: ByProjectKeyRequestBuilder,
  { source, origin, destination, channelId, copies, options }: CatalogContext
) {
  const products = new Map<string, Product>();
  const categories = new Map<string, Category>();
  const prices = new Map<string, StandalonePrice[]>();
  if (copies.size || options.pricePercent !== undefined) {
    for (const setting of source.productSelections.filter((s) => s.active)) {
      const resource = api
        .productSelections()
        .withId({ ID: setting.productSelection.id });
      const selection = yield* request(
        "Read selection",
        async () => await resource.get().execute()
      );
      if (selection.mode !== "Individual") {
        return yield* fail(
          "Demo catalog copy requires inclusive Product Selections."
        );
      }
      const members = yield* request(
        "Read selection membership",
        async () =>
          await resource
            .products()
            .get({ queryArgs: { limit, expand: "product", withTotal: true } })
            .execute()
      );
      if (members.results.length !== selection.productCount) {
        return yield* fail(
          "Incomplete Product Selection. Check selection size and retry."
        );
      }
      for (const member of members.results) {
        const product = member.product.obj;
        if (
          !product ||
          member.variantSelection ||
          !product.masterData.published
        ) {
          return yield* fail("Demo copy requires published whole products.");
        }
        products.set(product.id, product);
      }
    }
    if (!products.size) {
      return yield* fail("Import products before copying demo catalog data.");
    }
    if (copies.size) {
      const response = yield* request(
        "Read categories",
        async () =>
          await api
            .categories()
            .get({ queryArgs: { limit, withTotal: true } })
            .execute()
      );
      const all = yield* Effect.try({
        try: () => complete(response, "categories"),
        catch: (cause) => fail(String(cause)),
      });
      for (const product of products.values()) {
        for (const reference of product.masterData.current.categories) {
          const category = all.find((c) => c.id === reference.id);
          if (!category) {
            return yield* fail("Missing product category.");
          }
          for (const item of [category, ...category.ancestors]) {
            const row = all.find((c) => c.id === item.id);
            if (!row) {
              return yield* fail("Missing category ancestor.");
            }
            categories.set(row.id, row);
          }
        }
      }
    }
    if (
      options.pricePercent !== undefined &&
      [...products.values()].some((p) => p.priceMode === "Standalone")
    ) {
      const where = `channel(id="${channelId}") and value(currencyCode in ("${origin.currency}", "${destination.currency}"))`;
      const response = yield* request(
        "Read standalone prices",
        async () =>
          await api
            .standalonePrices()
            .get({ queryArgs: { limit, where, withTotal: true } })
            .execute()
      );
      const rows = yield* Effect.try({
        try: () => complete(response, "prices"),
        catch: (cause) => fail(String(cause)),
      });
      for (const row of rows) {
        const list = prices.get(row.sku) ?? [];
        list.push(row);
        prices.set(row.sku, list);
      }
    }
  }
  const plan = yield* Effect.try({
    catch: (cause) => fail(String(cause)),
    try: () => {
      const standalone: StandalonePriceDraft[] = [];
      const updates: {
        id: string;
        version: number;
        actions: ProductUpdateAction[];
      }[] = [];
      const taxonomy: {
        id: string;
        version: number;
        actions: CategoryUpdateAction[];
      }[] = [];
      let embedded = 0;
      for (const category of categories.values()) {
        const changes = localizedFields(category, copies);
        if (changes.length) {
          taxonomy.push({
            id: category.id,
            version: category.version,
            actions: changes,
          });
        }
      }
      for (const product of products.values()) {
        const { current } = product.masterData;
        const changes: ProductUpdateAction[] = localizedFields(
          current,
          copies
        ).map((change) => ({ ...change, staged: false }));
        if (options.pricePercent !== undefined) {
          for (const variant of [current.masterVariant, ...current.variants]) {
            const { sku } = variant;
            if (!sku) {
              throw new Error(`Missing SKU on ${product.id}.`);
            }
            const external = product.priceMode === "Standalone";
            const price = missingPrice(
              external ? (prices.get(sku) ?? []) : (variant.prices ?? []),
              channelId,
              origin.currency,
              destination.currency,
              options.pricePercent
            );
            if (!price) {
              continue;
            }
            if (external) {
              standalone.push({ ...price, sku, active: true });
            } else {
              changes.push({
                action: "addPrice",
                price,
                variantId: variant.id,
                staged: false,
              });
              embedded += 1;
            }
          }
        }
        if (changes.length) {
          if (product.masterData.hasStagedChanges) {
            throw new Error(
              `Review pending changes on product ${product.id} before updating it.`
            );
          }
          updates.push({
            id: product.id,
            version: product.version,
            actions: changes,
          });
        }
      }
      return { updates, taxonomy, standalone, embedded };
    },
  });
  return plan;
});

export const prepareStorefront = Effect.fn("Commercetools.prepareStorefront")(
  function* (
    api: ByProjectKeyRequestBuilder,
    storefronts: readonly StorefrontConfig[],
    options: StorefrontOptions
  ) {
    const markets = storefronts.filter((s) => s.storeKey === options.store);
    const [destination] = markets;
    const sources = storefronts.filter(
      (s) => s.storeKey === options.sourceStore
    );
    const [origin] = sources;
    if (
      !destination ||
      !origin ||
      origin.storeKey === destination.storeKey ||
      sources.some((s) => s.currency !== origin.currency)
    ) {
      return yield* fail(
        "Choose distinct configured source and target Stores with a single currency each."
      );
    }
    const copies = new Map<string, string>();
    for (const pair of options.copyLocale) {
      const [to, from, ...extra] = pair.split("=");
      if (
        !to ||
        !from ||
        extra.length ||
        copies.has(to) ||
        !markets.some((s) => s.locale === to)
      ) {
        return yield* fail(
          "Use --copy-locale TARGET=SOURCE once per configured target locale."
        );
      }
      copies.set(to, from);
    }
    const project = yield* request(
      "Read project",
      async () => await api.get().execute()
    );
    const source = yield* findProjectStore(api, origin.storeKey);
    const existing = yield* findProjectStore(api, destination.storeKey);
    if (!source) {
      return yield* fail(`Missing source Store ${origin.storeKey}.`);
    }
    const draft = yield* Effect.try({
      try: () => storeDraft(source, markets),
      catch: (cause) => fail(String(cause)),
    });
    if (existing && !compatible(existing, draft)) {
      return yield* fail(
        `Existing Store ${destination.storeKey} has conflicting channels, languages, countries or assortment.`
      );
    }
    const [channel] = source.distributionChannels;
    if (!channel) {
      return yield* fail("Missing distribution channel.");
    }
    const actions = projectLocaleActions(project, {
      locales: [destination.locale, ...markets.slice(1).map((m) => m.locale)],
      storefronts: markets,
    });
    const plan = yield* planCatalog(api, {
      source,
      origin,
      destination,
      channelId: channel.id,
      copies,
      options,
    });
    if (options.apply) {
      if (actions.length) {
        yield* request(
          "Extend project locales",
          async () =>
            await api
              .post({ body: { version: project.version, actions } })
              .execute()
        );
      }
      for (const { id, ...body } of plan.taxonomy) {
        yield* request(
          `Update category ${id}`,
          async () =>
            await api.categories().withId({ ID: id }).post({ body }).execute()
        );
      }
      for (const { id, ...body } of plan.updates) {
        yield* request(
          `Update product ${id}`,
          async () =>
            await api.products().withId({ ID: id }).post({ body }).execute()
        );
      }
      yield* Effect.forEach(
        plan.standalone,
        (body) =>
          request(
            `Create price for ${body.sku}`,
            async () => await api.standalonePrices().post({ body }).execute()
          ),
        { concurrency: 4, discard: true }
      );
      if (!existing) {
        yield* request(
          "Create Store",
          async () => await api.stores().post({ body: draft }).execute()
        );
      }
    }
    return {
      project: project.key,
      mode: options.apply ? "apply" : "plan",
      store: draft.key,
      createStore: !existing,
      projectActions: actions.map((a) => a.action),
      products: plan.updates.length,
      categories: plan.taxonomy.length,
      standalonePrices: plan.standalone.length,
      embeddedPrices: plan.embedded,
    };
  }
);
