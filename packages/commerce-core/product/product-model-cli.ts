import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { Schema } from "effect";

import { generateProductModel } from "./generate";
import {
  decodeProductModel,
  productModel,
  productModelJsonSchema,
} from "./product-model";

const usage = `product-model generate [--model model.json]
  Regenerates the storefront's Product Type schemas and types from
  product/product-model.json. With --model, installs that file as the
  Product Model first. Rebuild the storefront afterwards.

product-model schema [--output schema.json]
  Prints the JSON Schema that describes product-model.json.
`;

const readJson = async (file: string) =>
  Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))(
    await readFile(path.resolve(file), "utf-8")
  );

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: "boolean" },
    model: { type: "string" },
    output: { type: "string" },
  },
});
const [command] = positionals;

if (values.help || command === undefined) {
  process.stdout.write(usage);
} else if (positionals.length > 1) {
  throw new Error("Unknown product-model command; use --help");
} else if (command === "generate") {
  const model =
    values.model === undefined
      ? productModel
      : decodeProductModel(await readJson(values.model));
  await generateProductModel(
    model,
    fileURLToPath(new URL("../", import.meta.url))
  );
  process.stdout.write(
    "Product Model types generated. Rebuild the storefront before using new types.\n"
  );
} else if (command === "schema") {
  const output = `${JSON.stringify(productModelJsonSchema(), null, 2)}\n`;
  if (values.output === undefined) {
    process.stdout.write(output);
  } else {
    await writeFile(path.resolve(values.output), output);
  }
} else {
  throw new Error("Unknown product-model command; use --help");
}
