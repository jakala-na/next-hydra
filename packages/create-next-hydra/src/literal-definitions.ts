import { Effect } from "effect";
import {
  NodeFlags,
  ScriptTarget,
  SyntaxKind,
  isArrayLiteralExpression,
  isAsExpression,
  isIdentifier,
  isParenthesizedExpression,
  isSatisfiesExpression,
  isSpreadElement,
  isStringLiteralLikeNode,
  isVariableStatement,
} from "typescript/ast";
import type { Expression } from "typescript/ast";
import { API, DiagnosticCategory, ModuleKind } from "typescript/sync";

import { InvalidComposition } from "./errors.ts";

const readValue = (
  expression: Expression,
  declarations: ReadonlyMap<string, Expression>,
  seen: ReadonlySet<string>
): string | string[] => {
  if (
    isAsExpression(expression) ||
    isSatisfiesExpression(expression) ||
    isParenthesizedExpression(expression)
  ) {
    return readValue(expression.expression, declarations, seen);
  }
  if (isStringLiteralLikeNode(expression) && expression.text.length > 0) {
    return expression.text;
  }
  if (isIdentifier(expression)) {
    const initializer = declarations.get(expression.text);
    if (!initializer || seen.has(expression.text)) {
      throw new Error(
        `Unresolved or circular local constant: ${expression.text}`
      );
    }
    return readValue(
      initializer,
      declarations,
      new Set([...seen, expression.text])
    );
  }
  if (isArrayLiteralExpression(expression)) {
    const values: string[] = [];
    for (const element of expression.elements) {
      const spread = isSpreadElement(element);
      const value = readValue(
        spread ? element.expression : element,
        declarations,
        seen
      );
      if (spread && Array.isArray(value)) {
        values.push(...value);
      } else if (!spread && !Array.isArray(value)) {
        values.push(value);
      } else {
        throw new Error(
          "String arrays may contain strings and spreads of local constant arrays only."
        );
      }
    }
    return values;
  }
  throw new Error(
    "Expected literal strings or local constant arrays; executable expressions and imported values are unsupported."
  );
};

/** Reads data without importing the module or executing any of its initializers. */
export const readStringArray = (
  module: string,
  exported: string,
  source: string
) =>
  Effect.try({
    catch: (error) =>
      new InvalidComposition({
        message: `Cannot inline ${module}#${exported}: ${error instanceof Error ? error.message : String(error)}`,
      }),
    try: () => {
      using api = new API();
      const diagnostics =
        api.transpileModule(source, {
          compilerOptions: {
            module: ModuleKind.ESNext,
            target: ScriptTarget.ES2022,
          },
          fileName: module,
          reportDiagnostics: true,
        }).diagnostics ?? [];
      const errorCategory: number = DiagnosticCategory.Error;
      if (
        diagnostics.some((diagnostic) => diagnostic.category === errorCategory)
      ) {
        throw new Error(
          "The definition module contains invalid TypeScript syntax."
        );
      }
      using parsed = api.createSourceFile(module, source);
      const { sourceFile: file } = parsed;
      const declarations = new Map<string, Expression>();
      const exportedNames = new Set<string>();
      for (const statement of file.statements) {
        if (!isVariableStatement(statement)) {
          continue;
        }
        // oxlint-disable-next-line no-bitwise -- TypeScript represents declaration kinds as bit flags.
        if ((statement.declarationList.flags & NodeFlags.Const) === 0) {
          continue;
        }
        const isExported = statement.modifiers?.some(
          (modifier) => modifier.kind === SyntaxKind.ExportKeyword
        );
        for (const declaration of statement.declarationList.declarations) {
          if (isIdentifier(declaration.name) && declaration.initializer) {
            if (declarations.has(declaration.name.text)) {
              throw new Error(
                `Duplicate constant declaration: ${declaration.name.text}`
              );
            }
            declarations.set(declaration.name.text, declaration.initializer);
            if (isExported) {
              exportedNames.add(declaration.name.text);
            }
          }
        }
      }
      const initializer = declarations.get(exported);
      if (!exportedNames.has(exported) || !initializer) {
        throw new Error(
          `Expected a directly exported const named ${exported}.`
        );
      }
      const values = readValue(initializer, declarations, new Set([exported]));
      if (!Array.isArray(values)) {
        throw new TypeError("The exported definition must be a string array.");
      }
      return values;
    },
  });
