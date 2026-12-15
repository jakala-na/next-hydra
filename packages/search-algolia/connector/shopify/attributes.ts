/* oxlint-disable anti-slop/no-runtime-typeof, anti-slop/no-unknown-parameters, anti-slop/no-unsafe-dictionary-type -- Self-contained transformation validates native connector JSON. */
import type {
  ProductAttributeDefinition,
  ProductModel,
} from "@repo/commerce-core/product/product-model";

export const objectValue = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Expected a Shopify search object");
  }
  return Object.fromEntries(Object.entries(value));
};

const scalarAttribute = (
  attribute: ProductAttributeDefinition,
  value: unknown
): string | number | boolean => {
  switch (attribute.type) {
    case "number":
    case "integer": {
      const parsed =
        typeof value === "string" && value.trim() !== ""
          ? Number(value)
          : value;
      if (
        typeof parsed !== "number" ||
        !Number.isFinite(parsed) ||
        (attribute.type === "integer" && !Number.isSafeInteger(parsed)) ||
        (attribute.minimum !== undefined && parsed < attribute.minimum) ||
        (attribute.maximum !== undefined && parsed > attribute.maximum)
      ) {
        throw new Error(`Invalid numeric commerce.${attribute.key}`);
      }
      return parsed;
    }
    case "boolean": {
      if (value === true || value === "true") {
        return true;
      }
      if (value === false || value === "false") {
        return false;
      }
      throw new Error(`Invalid boolean commerce.${attribute.key}`);
    }
    case "enum": {
      if (
        typeof value !== "string" ||
        !attribute.values?.some(({ key }) => key === value)
      ) {
        throw new Error(`Unknown enum key in commerce.${attribute.key}`);
      }
      return value;
    }
    case "product-reference": {
      if (
        typeof value !== "string" ||
        !/^gid:\/\/shopify\/Product\/\d+$/u.test(value)
      ) {
        throw new Error(
          `Invalid product reference in commerce.${attribute.key}`
        );
      }
      return value;
    }
    case "text": {
      if (
        typeof value !== "string" ||
        (attribute.minLength !== undefined &&
          value.length < attribute.minLength) ||
        (attribute.maxLength !== undefined &&
          value.length > attribute.maxLength)
      ) {
        throw new Error(`Invalid text commerce.${attribute.key}`);
      }
      return value;
    }
    default: {
      throw new Error("Unsupported commerce search attribute type");
    }
  }
};

export const shopifySearchAttributes = (
  record: Record<string, unknown>,
  model: ProductModel
) => {
  const meta = record.meta === undefined ? {} : objectValue(record.meta);
  const productFields =
    meta.commerce === undefined ? {} : objectValue(meta.commerce);
  const typeKey = productFields.productType ?? "generic-product";
  if (typeof typeKey !== "string") {
    throw new TypeError("Invalid commerce.productType");
  }
  const definition = model.productTypes.find(({ key }) => key === typeKey);
  if (!definition) {
    throw new Error(`Unknown commerce.productType: ${typeKey}`);
  }
  const variants =
    Array.isArray(record.variants) && record.variants.length > 0
      ? record.variants.map(objectValue)
      : [record];
  const facets = new Map<string, Set<string | number | boolean>>();
  for (const variant of variants) {
    const variantMeta =
      variant.meta === undefined ? {} : objectValue(variant.meta);
    const variantFields =
      variantMeta.commerce === undefined
        ? {}
        : objectValue(variantMeta.commerce);
    const fields = { ...productFields, ...variantFields };
    for (const attribute of definition.attributes) {
      const raw = Object.hasOwn(fields, attribute.key)
        ? fields[attribute.key]
        : undefined;
      if (raw === undefined || raw === null) {
        if (attribute.required) {
          throw new Error(
            `Missing required commerce.${attribute.key}; configure Algolia metafield indexing`
          );
        }
        continue;
      }
      const input: unknown =
        attribute.list && typeof raw === "string" ? JSON.parse(raw) : raw;
      if (attribute.list && !Array.isArray(input)) {
        throw new Error(`Expected a list in commerce.${attribute.key}`);
      }
      const values = attribute.list && Array.isArray(input) ? input : [input];
      const selected =
        facets.get(attribute.key) ?? new Set<string | number | boolean>();
      const parsed = values.map((value) => scalarAttribute(attribute, value));
      if (attribute.list && new Set(parsed).size !== parsed.length) {
        throw new Error(`Duplicate list values in commerce.${attribute.key}`);
      }
      for (const value of parsed) {
        selected.add(value);
      }
      facets.set(attribute.key, selected);
    }
  }
  return {
    attributeFacets: Object.fromEntries(
      [...facets].map(([key, values]) => [key, [...values]])
    ),
    productType: definition.key,
  };
};
