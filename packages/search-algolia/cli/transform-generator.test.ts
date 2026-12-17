/* oxlint-disable effecttsgo/node-builtin-import -- This artifact-integrity test reads the same local source file consumed by the Node-based generator. */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { runInNewContext } from "node:vm";

import { localization } from "@repo/site-config";
import { describe, expect, it } from "vitest";

import { ALGOLIA_COMMERCETOOLS_TRANSFORMATION_SOURCE } from "../connector/commercetools/generated-transform";
import { serializeAlgoliaCommercetoolsTransformationConfiguration } from "../connector/commercetools/transform";
import { buildAlgoliaCommercetoolsTransformationSource } from "./transform-generator";

const [{ currency, locale }] = localization.storefronts;
const minorUnits =
  10 **
  (new Intl.NumberFormat("en", {
    currency,
    style: "currency",
  }).resolvedOptions().maximumFractionDigits ?? 2);

describe(buildAlgoliaCommercetoolsTransformationSource, () => {
  it("produces standalone Algolia JavaScript from the typed transformation", async () => {
    const source = await readFile(
      path.join(process.cwd(), "connector/commercetools/transform.ts"),
      "utf-8"
    );
    const generated = buildAlgoliaCommercetoolsTransformationSource(source);
    expect(ALGOLIA_COMMERCETOOLS_TRANSFORMATION_SOURCE).toBe(generated);
    const result: unknown = await runInNewContext(
      `${ALGOLIA_COMMERCETOOLS_TRANSFORMATION_SOURCE}; transform(record, helper)`,
      {
        helper: {
          secrets: {
            get: (name: string) =>
              name === "CONFIGURATION"
                ? serializeAlgoliaCommercetoolsTransformationConfiguration({
                    priceCustomerGroupIds: ["contractors-id", "gold-id"],
                  })
                : undefined,
          },
        },
        record: {
          name: { [locale]: "Excavator" },
          objectID: "product-1",
          slug: { [locale]: "excavator" },
          variants: [
            {
              id: "variant-1",
              prices: {
                [currency]: {
                  min: 8000,
                  priceValues: [
                    { id: "public", value: 10_000 },
                    { id: "gold", value: 6000, customerGroupID: "gold-id" },
                    {
                      customerGroupID: "contractors-id",
                      id: "contractors",
                      value: 8000,
                    },
                  ],
                },
              },
            },
          ],
        },
      },
      { timeout: 1000 }
    );

    expect(generated).toContain("async function transform(");
    expect(generated).not.toMatch(
      /^\s*(?:import\s|export\s|(?:interface|type|declare)\s+\w)/mu
    );
    expect(result).toMatchObject([
      {
        objectID: "product-1",
        price: { [currency]: 10_000 / minorUnits },
        priceAudienceIds: ["public"],
      },
      {
        objectID: "product-1--group%3Acontractors-id",
        price: { [currency]: 8000 / minorUnits },
        priceAudienceIds: ["group:contractors-id"],
      },
      {
        objectID: "product-1--group%3Agold-id",
        price: { [currency]: 6000 / minorUnits },
        priceAudienceIds: ["group:gold-id"],
      },
    ]);
  });
});
