import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

import { renderReport } from "@repo/cli-core/command-output";
import {
  decodeProductModel,
  productModel,
} from "@repo/commerce-core/product/product-model";
import { Schema } from "effect";

import { catalogJsonSchema, decodeCatalog } from "./catalog/model";
import { decodeStoreSetup, storeSetupJsonSchema } from "./catalog/stores";

const readJson = async (file: string) =>
  Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))(
    await readFile(path.resolve(file), "utf-8")
  );

const printCatalogResult = (summary: string) =>
  process.stdout.write(
    `${renderReport(
      {
        outcome: "ready",
        summary,
        sections: [],
        tasks: [],
      },
      {
        color: process.stdout.isTTY ?? false,
        width: process.stdout.columns ?? 80,
      }
    )}\n`
  );

const usage =
  "catalog validate [--model model.json] --catalog catalog.json [--stores stores.json]\ncatalog schema <catalog|stores> [--model model.json] [--output schema.json]\nNeither command writes application files. The Product Model has its own commands: pnpm --filter @repo/commerce-core product-model generate|schema.\n";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    catalog: { type: "string" },
    help: { type: "boolean" },
    model: { type: "string" },
    output: { type: "string" },
    stores: { type: "string" },
  },
});
const [command = "validate", document, ...rest] = positionals;
const loadModel = async () =>
  values.model === undefined
    ? productModel
    : decodeProductModel(await readJson(values.model));
if (values.help) {
  process.stdout.write(usage);
} else if (command === "validate" && document === undefined) {
  if (values.stores !== undefined && values.catalog === undefined) {
    throw new Error("Validating --stores also requires its --catalog file");
  }
  const model = await loadModel();
  const checked = ["Product Model"];
  if (values.catalog !== undefined) {
    const catalog = decodeCatalog(await readJson(values.catalog), model);
    checked.push("catalog");
    if (values.stores !== undefined) {
      const input = await readJson(values.stores);
      const { sourceCatalog } = Schema.decodeUnknownSync(
        Schema.Struct({ sourceCatalog: Schema.String })
      )(input);
      decodeStoreSetup(input, { [sourceCatalog]: catalog });
      checked.push("Stores, assortments and price lists");
    }
  }
  printCatalogResult(`Valid: ${checked.join(", ")}.`);
} else if (
  command === "schema" &&
  (document === "catalog" || document === "stores") &&
  rest.length === 0
) {
  const schema =
    document === "catalog"
      ? catalogJsonSchema(await loadModel())
      : storeSetupJsonSchema();
  const output = `${JSON.stringify(schema, null, 2)}\n`;
  if (values.output === undefined) {
    process.stdout.write(output);
  } else {
    await writeFile(path.resolve(values.output), output);
  }
} else {
  throw new Error(`Unknown catalog command.\n${usage}`);
}
