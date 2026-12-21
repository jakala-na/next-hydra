import { Effect } from "effect";
import ts from "typescript";

import { InvalidComposition } from "./errors.ts";

const readValue = (
  expression: ts.Expression,
  declarations: ReadonlyMap<string, ts.Expression>,
  seen: ReadonlySet<string>
): string | string[] => {
  if (
    ts.isAsExpression(expression) ||
    ts.isSatisfiesExpression(expression) ||
    ts.isParenthesizedExpression(expression)
  ) {
    return readValue(expression.expression, declarations, seen);
  }
  if (ts.isStringLiteralLike(expression) && expression.text.length > 0) {
    return expression.text;
  }
  if (ts.isIdentifier(expression)) {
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
  if (ts.isArrayLiteralExpression(expression)) {
    const values: string[] = [];
    for (const element of expression.elements) {
      const spread = ts.isSpreadElement(element);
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
      const diagnostics =
        ts.transpileModule(source, {
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
          },
          fileName: module,
          reportDiagnostics: true,
        }).diagnostics ?? [];
      if (
        diagnostics.some(
          (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error
        )
      ) {
        throw new Error(
          "The definition module contains invalid TypeScript syntax."
        );
      }
      const file = ts.createSourceFile(
        module,
        source,
        ts.ScriptTarget.ES2022,
        true
      );
      const declarations = new Map<string, ts.Expression>();
      const exportedNames = new Set<string>();
      for (const statement of file.statements) {
        if (!ts.isVariableStatement(statement)) {
          continue;
        }
        // oxlint-disable-next-line no-bitwise -- TypeScript represents declaration kinds as bit flags.
        if ((statement.declarationList.flags & ts.NodeFlags.Const) === 0) {
          continue;
        }
        const isExported = statement.modifiers?.some(
          (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword
        );
        for (const declaration of statement.declarationList.declarations) {
          if (ts.isIdentifier(declaration.name) && declaration.initializer) {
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
