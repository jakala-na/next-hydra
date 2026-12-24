import { readFile } from "node:fs/promises";

import { ScriptTarget } from "typescript/ast";
import { API, ModuleKind } from "typescript/sync";

/** Emit the same pure mapper used locally, rather than a second handwritten implementation. */
export const shopifyTransformationSource = async (): Promise<string> => {
  const modules = await Promise.all(
    ["attributes.ts", "transform.ts"].map(
      async (file) => await readFile(new URL(file, import.meta.url), "utf-8")
    )
  );
  const source = modules.join("\n").replaceAll(/^import[\s\S]*?;\n/gmu, "");
  using api = new API();
  const compiled = api
    .transpileModule(source, {
      compilerOptions: {
        module: ModuleKind.ESNext,
        removeComments: true,
        target: ScriptTarget.ES2022,
      },
    })
    .outputText.replaceAll(/^export\s+/gmu, "");
  return `${compiled}\nasync function transform(record, helper) {
    const configuration = helper?.secrets?.get("CONFIGURATION");
    if (!configuration) throw new Error("Shopify search transformation is missing CONFIGURATION");
    return projectShopifyRecords(record, JSON.parse(configuration));
  }`;
};
