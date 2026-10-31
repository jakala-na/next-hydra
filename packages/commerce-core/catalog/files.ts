import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { Schema } from "effect";

import { productModelSignature } from "../product/generated/attributes";
import { CompanyCatalogAssignments, companyCatalogPlans } from "./company";
import type { Catalog, CatalogSources } from "./model";
import { CatalogName, decodeCatalog } from "./model";
import { productModel } from "./product-model";
import { decodeSellingCatalog } from "./selling";

/** Node-only starter source loader, shared by the selected provider's import CLI. */
export const assertGeneratedModel = () => {
  if (
    createHash("sha256").update(JSON.stringify(productModel)).digest("hex") !==
    productModelSignature
  ) {
    throw new Error(
      "Product model changed; run pnpm --filter @repo/commerce-core catalog generate and rebuild before importing"
    );
  }
};
export const loadCatalog = (name: CatalogName) => {
  assertGeneratedModel();
  const file = new URL(`${CatalogName.make(name)}.json`, import.meta.url);
  return decodeCatalog(
    Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))(
      readFileSync(file, "utf-8")
    )
  );
};

/** Explicit custom input; relative paths resolve from the invoking process. */
export const loadCatalogFile = (file: string) => {
  assertGeneratedModel();
  return decodeCatalog(JSON.parse(readFileSync(file, "utf-8")));
};
export type { CatalogSources } from "./model";
export const loadCatalogSources = (
  environment: Readonly<Record<string, string | undefined>> = {}
): CatalogSources => {
  const { COMMERCE_CATALOG_FILE: file, COMMERCE_CATALOG_NAME: name } =
    environment;
  if (file === undefined && name === undefined) {
    // oxlint-disable-next-line anti-slop/no-known-value-widening -- Catalog names are runtime input; both branches implement the dynamic CatalogSources contract.
    return { b2b: loadCatalog("b2b"), b2c: loadCatalog("b2c") };
  }
  if (file === undefined || name === undefined) {
    throw new Error(
      "Set both COMMERCE_CATALOG_FILE and COMMERCE_CATALOG_NAME for a custom catalog"
    );
  }
  // oxlint-disable-next-line anti-slop/no-known-value-widening -- Custom catalog names are supplied by the operator at runtime.
  return { [CatalogName.make(name)]: loadCatalogFile(file) };
};

export const catalogByName = (
  catalogs: Readonly<Record<string, Catalog>>,
  name: string
): Catalog => {
  const catalog = catalogs[name];
  if (catalog === undefined) {
    throw new Error(`Missing catalog: ${name}`);
  }
  return catalog;
};

export const loadSellingCatalog = (catalogs: CatalogSources, file?: string) => {
  const input = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))(
    readFileSync(file ?? new URL("b2b-selling.json", import.meta.url), "utf-8")
  );
  return decodeSellingCatalog(input, catalogs);
};

export const loadCompanyCatalogSetup = (
  environment: Readonly<Record<string, string | undefined>> = {}
) => {
  const assignmentFile = environment.COMMERCE_B2B_ASSIGNMENTS_FILE;
  if (!assignmentFile) {
    throw new Error(
      "Set COMMERCE_B2B_ASSIGNMENTS_FILE to an explicit company assignments JSON file before planning or importing"
    );
  }
  const catalogs = loadCatalogSources(environment);
  const selling = loadSellingCatalog(
    catalogs,
    environment.COMMERCE_SELLING_CATALOG_FILE
  );
  const assignments = Schema.decodeUnknownSync(
    Schema.fromJsonString(CompanyCatalogAssignments)
  )(readFileSync(assignmentFile, "utf-8"), { onExcessProperty: "error" });
  return {
    catalogs,
    plans: companyCatalogPlans(assignments, selling, catalogs),
    selling,
  };
};
