import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { Schema } from "effect";

const ProductAttributeElementType = Schema.Struct({ name: Schema.String });
const ProductAttributeType = Schema.Struct({
  elementType: Schema.optional(ProductAttributeElementType),
  name: Schema.String,
});
type ProductAttributeType = typeof ProductAttributeType.Type;
const ProductTypeAttribute = Schema.Struct({
  attributeConstraint: Schema.optional(Schema.String),
  name: Schema.String,
  type: ProductAttributeType,
});
const ProductTypeSchema = Schema.Struct({
  attributes: Schema.optional(Schema.Array(ProductTypeAttribute)),
  key: Schema.String,
});
type ProductTypeSchema = typeof ProductTypeSchema.Type;

const propertyName = (value: string): string => JSON.stringify(value);

const valueTypes = (attributeType: ProductAttributeType): readonly string[] => {
  switch (attributeType.name) {
    case "boolean": {
      return ["boolean"];
    }
    case "number": {
      return ["number"];
    }
    case "ltext": {
      return ["LocalizedStringByAlgoliaConnectorLocale"];
    }
    case "lenum": {
      return [
        "AlgoliaCommercetoolsEnumValue",
        "LocalizedStringByAlgoliaConnectorLocale",
        "string",
      ];
    }
    case "enum": {
      return ["AlgoliaCommercetoolsEnumValue", "string"];
    }
    case "reference": {
      return ["AlgoliaCommercetoolsProductReference", "string"];
    }
    case "text": {
      return ["string"];
    }
    case "set": {
      if (attributeType.elementType === undefined) {
        throw new Error("Product Attribute set has no element type");
      }
      return [
        `readonly (${valueTypes(attributeType.elementType).join(" | ")})[]`,
      ];
    }
    default: {
      throw new Error(
        `Unsupported Product Attribute type for Algolia: ${attributeType.name}`
      );
    }
  }
};

const collectAttributeTypes = (
  schemas: readonly ProductTypeSchema[],
  scope: "root" | "variant"
): Map<string, Set<string>> => {
  const fields = new Map<string, Set<string>>();
  for (const schema of schemas) {
    for (const attribute of schema.attributes ?? []) {
      const attributeScope =
        attribute.attributeConstraint === "SameForAll" ? "root" : "variant";
      if (attributeScope !== scope) {
        continue;
      }
      const types = fields.get(attribute.name) ?? new Set<string>();
      for (const type of valueTypes(attribute.type)) {
        types.add(type);
      }
      fields.set(attribute.name, types);
    }
  }
  return fields;
};

const typeProperties = (fields: Map<string, Set<string>>): string => {
  if (fields.size === 0) {
    return "  readonly [key: string]: never;";
  }
  const entries = [...fields.entries()];
  // oxlint-disable-next-line unicorn/no-array-sort -- generated output must be stable across schema file ordering
  entries.sort(([left], [right]) => left.localeCompare(right));
  return entries
    .map(
      ([name, types]) =>
        `  readonly ${propertyName(name)}?: ${[...types].join(" | ")};`
    )
    .join("\n");
};

export const buildAlgoliaCommercetoolsProductSource = (
  schemas: readonly ProductTypeSchema[]
): string => {
  if (schemas.length === 0) {
    throw new Error("At least one Product Type schema is required");
  }
  const rootAttributes = collectAttributeTypes(schemas, "root");
  const variantAttributes = collectAttributeTypes(schemas, "variant");

  return `// This file is generated. Do not edit it manually.
// Run \`pnpm cli search types generate\` to regenerate.

import type { FieldPath } from "@repo/commerce-core/product";
import { localization } from "@repo/site-config";

type ConfiguredStorefront = (typeof localization.storefronts)[number];

export type AlgoliaConnectorLocale = ConfiguredStorefront["locale"];
export const ALGOLIA_CONNECTOR_LOCALES: readonly AlgoliaConnectorLocale[] = [
  ...new Set(localization.storefronts.map(({ locale }) => locale)),
];

export type AlgoliaConnectorCurrency = ConfiguredStorefront["currency"];
export const ALGOLIA_CONNECTOR_CURRENCIES: readonly AlgoliaConnectorCurrency[] =
  [...new Set(localization.storefronts.map(({ currency }) => currency))];

/** Declares the configured values that the import-free transformation uses. */
export const ALGOLIA_TRANSFORMATION_BINDINGS = \`const ALGOLIA_CONNECTOR_CURRENCIES = \${JSON.stringify(ALGOLIA_CONNECTOR_CURRENCIES)};
const ALGOLIA_CONNECTOR_LOCALES = \${JSON.stringify(ALGOLIA_CONNECTOR_LOCALES)};
\`;

export const isAlgoliaConnectorCurrency = (
  currency: string
): currency is AlgoliaConnectorCurrency =>
  ALGOLIA_CONNECTOR_CURRENCIES.some(
    (candidate: string) => candidate === currency
  );

export const algoliaConnectorCurrency = (
  currency: string
): AlgoliaConnectorCurrency => {
  if (!isAlgoliaConnectorCurrency(currency)) {
    throw new Error(\`Unsupported Algolia connector currency \${currency}\`);
  }
  return currency;
};

export const isAlgoliaConnectorLocale = (
  locale: string
): locale is AlgoliaConnectorLocale =>
  ALGOLIA_CONNECTOR_LOCALES.some((candidate: string) => candidate === locale);

export const algoliaConnectorLocale = (
  locale: string
): AlgoliaConnectorLocale => {
  if (!isAlgoliaConnectorLocale(locale)) {
    throw new Error(\`Unsupported Algolia connector locale \${locale}\`);
  }
  return locale;
};

export type LocalizedStringByAlgoliaConnectorLocale = Partial<
  Record<AlgoliaConnectorLocale, string>
>;

export interface AlgoliaCommercetoolsEnumValue {
  readonly key: string;
  readonly label?: LocalizedStringByAlgoliaConnectorLocale | string;
}

export interface AlgoliaCommercetoolsProductReference {
  readonly id: string;
  readonly typeId: "product";
}

export interface AlgoliaCommercetoolsRootAttributes {
${typeProperties(rootAttributes)}
}

export interface AlgoliaCommercetoolsVariantAttributes {
${typeProperties(variantAttributes)}
}

export interface AlgoliaCommercetoolsRawPriceValue {
  readonly channelID?: string;
  readonly customerGroupID?: string;
  readonly discountedValue?: number;
  readonly discountID?: string;
  readonly id: string;
  readonly value: number;
}

export interface AlgoliaCommercetoolsRawPriceBucket {
  readonly max?: number;
  readonly min: number;
  readonly priceValues?: readonly AlgoliaCommercetoolsRawPriceValue[];
}

export interface AlgoliaCommercetoolsImageObject {
  readonly dimensions?: {
    readonly height: number;
    readonly width: number;
  };
  readonly label?: string;
  readonly url: string;
}

export type AlgoliaCommercetoolsImage = string | AlgoliaCommercetoolsImageObject;

export interface AlgoliaCommercetoolsRawVariant {
  readonly attributes?: AlgoliaCommercetoolsVariantAttributes;
  readonly id: string;
  readonly images?: readonly AlgoliaCommercetoolsImage[];
  readonly isInStock?: boolean;
  readonly key?: string;
  readonly prices?: Partial<
    Record<AlgoliaConnectorCurrency, AlgoliaCommercetoolsRawPriceBucket>
  >;
  readonly sku?: string;
}

export interface AlgoliaCommercetoolsRawProduct {
  readonly attributes?: AlgoliaCommercetoolsRootAttributes;
  readonly categories?: Partial<
    Record<
      AlgoliaConnectorLocale,
      Readonly<Record<string, readonly string[]>>
    >
  >;
  readonly categoryKeys?: Partial<
    Record<AlgoliaConnectorLocale, readonly string[]>
  >;
  readonly description?: LocalizedStringByAlgoliaConnectorLocale;
  readonly key?: string;
  readonly name?: LocalizedStringByAlgoliaConnectorLocale;
  readonly objectID: string;
  readonly productType?: string;
  readonly slug?: LocalizedStringByAlgoliaConnectorLocale;
  readonly variants: readonly AlgoliaCommercetoolsRawVariant[];
}

export interface AlgoliaProductCategory {
  readonly key: string;
  readonly label: LocalizedStringByAlgoliaConnectorLocale;
}

export interface AlgoliaProductMoney {
  readonly centAmount: number;
  readonly currencyCode: AlgoliaConnectorCurrency;
}

export interface AlgoliaProductCardRecord {
  readonly availableForSale: boolean;
  readonly description?: LocalizedStringByAlgoliaConnectorLocale;
  readonly featuredImage?: {
    readonly altText?: string;
    readonly url: string;
  };
  readonly id: string;
  readonly slug: LocalizedStringByAlgoliaConnectorLocale;
  readonly regularStartingPrice?: Partial<Record<AlgoliaConnectorCurrency, AlgoliaProductMoney>>;
  readonly startingPrice?: Partial<
    Record<AlgoliaConnectorCurrency, AlgoliaProductMoney>
  >;
  readonly title: LocalizedStringByAlgoliaConnectorLocale;
}

export interface AlgoliaProductVariantRecord {
  readonly attributes?: AlgoliaCommercetoolsVariantAttributes;
  readonly id: string;
  readonly key?: string;
  readonly sku?: string;
}

/** Provider record stored once per Product price-audience slice. */
export interface AlgoliaProductRecord {
  readonly attributeFacets: Partial<
    Record<AlgoliaConnectorLocale, Readonly<Record<string, readonly (boolean | number | string)[]>>>
  >;
  readonly attributes?: AlgoliaCommercetoolsRootAttributes;
  readonly availability: "in-stock" | "out-of-stock";
  readonly categories: readonly AlgoliaProductCategory[];
  readonly category: Partial<
    Record<AlgoliaConnectorLocale, readonly string[]>
  >;
  readonly priceAudienceIds: readonly string[];
  readonly objectID: string;
  readonly price?: Partial<Record<AlgoliaConnectorCurrency, number>>;
  readonly productCard: AlgoliaProductCardRecord;
  readonly variants: readonly AlgoliaProductVariantRecord[];
}

export type AlgoliaCommercetoolsProductFieldPath =
  FieldPath<AlgoliaCommercetoolsRawProduct>;

export type AlgoliaProductFieldPath = FieldPath<AlgoliaProductRecord>;

export const algoliaProductFieldPath = <Path extends AlgoliaProductFieldPath>(
  path: Path
): Path => path;
`;
};

export const readAlgoliaProductTypeSchemas = async (
  schemaDirectory: string
): Promise<readonly ProductTypeSchema[]> => {
  const directoryEntries = await readdir(schemaDirectory);
  const files = directoryEntries.filter((file) => file.endsWith(".json"));
  // oxlint-disable-next-line unicorn/no-array-sort -- filesystem enumeration order is not portable
  files.sort();
  return await Promise.all(
    files.map(async (file) => {
      const source = await readFile(path.join(schemaDirectory, file), "utf-8");
      const decoded: unknown = JSON.parse(source);
      return Schema.decodeUnknownSync(ProductTypeSchema)(decoded);
    })
  );
};

export const generateAlgoliaCommercetoolsProductTypes = async (options: {
  readonly outputFile: string;
  readonly schemaDirectory: string;
}): Promise<void> => {
  const schemas = await readAlgoliaProductTypeSchemas(options.schemaDirectory);
  const source = buildAlgoliaCommercetoolsProductSource(schemas);
  await mkdir(path.dirname(options.outputFile), { recursive: true });
  await writeFile(options.outputFile, source, "utf-8");
};
