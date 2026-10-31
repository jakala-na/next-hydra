import { readFile } from "node:fs/promises";

import ts from "typescript";

import type { ShopifySearchContext } from "./transform";

/** Emit the same pure mapper used locally, rather than a second handwritten implementation. */
export const shopifyTransformationSource = async (
  context: ShopifySearchContext
): Promise<string> => {
  const source = await readFile(
    new URL("transform.ts", import.meta.url),
    "utf-8"
  );
  const compiled = ts
    .transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        removeComments: true,
        target: ts.ScriptTarget.ES2022,
      },
    })
    .outputText.replaceAll(/^export\s+/gmu, "");
  return `${compiled}\nasync function transform(record) { return projectShopifyRecord(record, ${JSON.stringify(context)}); }`;
};
