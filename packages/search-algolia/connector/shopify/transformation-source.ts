import { readFile } from "node:fs/promises";

import ts from "typescript";

import type { ShopifySearchContext } from "./transform";

/** Emit the same pure mapper used locally, rather than a second handwritten implementation. */
export const shopifyTransformationSource = async (
  context: ShopifySearchContext
): Promise<string> => {
  const modules = await Promise.all(
    ["attributes.ts", "transform.ts"].map(
      async (file) => await readFile(new URL(file, import.meta.url), "utf-8")
    )
  );
  const source = modules.join("\n").replaceAll(/^import[\s\S]*?;\n/gmu, "");
  const compiled = ts
    .transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        removeComments: true,
        target: ts.ScriptTarget.ES2022,
      },
    })
    .outputText.replaceAll(/^export\s+/gmu, "");
  return `${compiled}\nasync function transform(record) { return projectShopifyRecords(record, ${JSON.stringify(context)}); }`;
};
