import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  ScriptKind,
  ScriptTarget,
  SyntaxKind,
  factory,
  isImportDeclaration,
  isInterfaceDeclaration,
  isTypeAliasDeclaration,
  isVariableStatement,
} from "typescript/ast";
import { API, ModuleKind } from "typescript/sync";

import { ALGOLIA_TRANSFORMATION_BINDINGS } from "../connector/commercetools/generated-product";

const forbiddenPatterns: readonly [RegExp, string][] = [
  [/\bimport\b/u, "imports"],
  [/\bexport\b/u, "exports"],
  [/\bsatisfies\b/u, "satisfies expressions"],
  [/^\s*(?:interface|type|declare)\s+/mu, "type declarations"],
];

const transformFunctionPattern = /\basync function transform\s*\(/u;

const runtimeSource = (api: API, source: string, fileName: string): string => {
  using parsed = api.createSourceFile(fileName, source, {
    scriptKind: ScriptKind.TS,
  });
  const { sourceFile } = parsed;
  const statements = sourceFile.statements.filter(
    (statement) =>
      !isImportDeclaration(statement) &&
      !isTypeAliasDeclaration(statement) &&
      !isInterfaceDeclaration(statement) &&
      !(
        isVariableStatement(statement) &&
        statement.modifiers?.some(
          (modifier) => modifier.kind === SyntaxKind.DeclareKeyword
        )
      )
  );
  return api.printer.printFile(
    factory.updateSourceFile(sourceFile, statements, sourceFile.endOfFileToken)
  );
};

export const buildAlgoliaCommercetoolsTransformationSource = (
  source: string,
  fileName = "transform.ts"
): string => {
  using api = new API();
  const transpiled = api.transpileModule(runtimeSource(api, source, fileName), {
    compilerOptions: {
      module: ModuleKind.ESNext,
      removeComments: true,
      target: ScriptTarget.ES2022,
    },
    fileName,
  }).outputText;
  const generated = `${ALGOLIA_TRANSFORMATION_BINDINGS}${transpiled.replaceAll(
    /^export\s+(?=(?:async\s+)?function|const|let|var|class)/gmu,
    ""
  )}`;
  for (const [pattern, label] of forbiddenPatterns) {
    if (pattern.test(generated)) {
      throw new Error(
        `Generated Algolia commercetools transformation contains ${label}`
      );
    }
  }
  if (!transformFunctionPattern.test(generated)) {
    throw new Error(
      "Generated Algolia commercetools transformation has no transform function"
    );
  }
  return generated;
};

export const generateAlgoliaCommercetoolsTransformation = async (options: {
  readonly outputFile: string;
  readonly sourceFile: string;
}): Promise<void> => {
  const source = await readFile(options.sourceFile, "utf-8");
  const transformation = buildAlgoliaCommercetoolsTransformationSource(
    source,
    options.sourceFile
  );
  const statements = transformation.slice(
    ALGOLIA_TRANSFORMATION_BINDINGS.length
  );
  const generated = `// This file is generated. Do not edit it manually.\n// Run \`pnpm cli search types generate\` to regenerate.\n/* oxlint-disable eslint/no-template-curly-in-string, eslint/prefer-template -- The generated source intentionally preserves template literals inside this string. */\n\nimport { ALGOLIA_TRANSFORMATION_BINDINGS } from "./generated-product";\n\nexport const ALGOLIA_COMMERCETOOLS_TRANSFORMATION_SOURCE = ALGOLIA_TRANSFORMATION_BINDINGS + ${JSON.stringify(statements)};\n`;
  await mkdir(path.dirname(options.outputFile), { recursive: true });
  await writeFile(options.outputFile, generated, "utf-8");
};
