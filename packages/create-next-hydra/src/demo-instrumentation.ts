import { Array as EffectArray, Effect, Order } from "effect";
import {
  ScriptKind,
  ScriptTarget,
  SyntaxKind,
  factory,
  isArrayLiteralExpression,
  isArrowFunction,
  isAsExpression,
  isConditionalExpression,
  isIdentifier,
  isImportDeclaration,
  isJsxAttribute,
  isJsxElement,
  isJsxExpression,
  isJsxFragment,
  isJsxSelfClosingElement,
  isJsxText,
  isLiteralExpression,
  isNamedImports,
  isNonNullExpression,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isStringLiteral,
  isStringLiteralLikeNode,
  isTemplateHead,
} from "typescript/ast";
import type {
  Expression,
  Identifier,
  JsxAttributes,
  Node,
  SourceFile,
} from "typescript/ast";
import { API, DiagnosticCategory, JsxEmit } from "typescript/sync";

import { InvalidComposition } from "./errors.ts";

export const demoArchitecturePackage = "@repo/demo-architecture";

function isDemoModule(value: string): boolean {
  return (
    value === demoArchitecturePackage ||
    value.startsWith(`${demoArchitecturePackage}/`)
  );
}

function importKind(moduleName: string): "boundary" | "toolbar" | undefined {
  if (moduleName === `${demoArchitecturePackage}/boundary`) {
    return "boundary";
  }
  if (moduleName === `${demoArchitecturePackage}/toolbar`) {
    return "toolbar";
  }
  return undefined;
}

interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

function metadataImportEdits(
  api: API,
  file: SourceFile,
  removed: readonly Edit[]
): Edit[] {
  const references = new Map<string, Identifier[]>();
  const visit = (node: Node): void => {
    if (isImportDeclaration(node)) {
      return;
    }
    if (isIdentifier(node)) {
      const matches = references.get(node.text) ?? [];
      matches.push(node);
      references.set(node.text, matches);
    }
    node.forEachChild(visit);
  };
  visit(file);
  const edits: Edit[] = [];
  for (const statement of file.statements) {
    if (
      !isImportDeclaration(statement) ||
      removed.some((edit) => edit.start === statement.getStart(file))
    ) {
      continue;
    }
    const clause = statement.importClause;
    const bindings = clause?.namedBindings;
    if (!(clause && bindings && isNamedImports(bindings))) {
      continue;
    }
    // Retain any binding referenced outside erased metadata. Unused imports
    // that predate this transform are not part of annotation removal.
    const retained = bindings.elements.filter((binding) => {
      const uses = references.get(binding.name.text) ?? [];
      return (
        uses.length === 0 ||
        uses.some(
          (use) =>
            !removed.some(
              (edit) => edit.start <= use.getStart(file) && use.end <= edit.end
            )
        )
      );
    });
    if (retained.length === bindings.elements.length) {
      continue;
    }
    let text = "";
    if (clause.name || retained.length > 0) {
      const updated = factory.updateImportDeclaration(
        statement,
        statement.modifiers,
        factory.updateImportClause(
          clause,
          clause.name,
          retained.length > 0
            ? factory.updateNamedImports(bindings, retained)
            : undefined
        ),
        statement.moduleSpecifier,
        statement.attributes
      );
      text = api.printer.printNode(updated);
    }
    edits.push({ end: statement.end, start: statement.getStart(file), text });
  }
  return edits;
}

const metadataProps = new Set([
  "caching",
  "cacheTags",
  "composition",
  "description",
  "getCaching",
  "getCacheLife",
  "getCacheTags",
  "name",
  "streaming",
]);

// Values describe the demo, never drive application work. Suppliers are lazy:
// their bodies run only in the demo runtime, so erasing them has no side effects.
function isMetadataValue(node: Expression): boolean {
  if (
    isIdentifier(node) ||
    isLiteralExpression(node) ||
    isArrowFunction(node) ||
    node.kind === SyntaxKind.TrueKeyword ||
    node.kind === SyntaxKind.FalseKeyword ||
    node.kind === SyntaxKind.NullKeyword
  ) {
    return true;
  }
  if (
    isParenthesizedExpression(node) ||
    isAsExpression(node) ||
    isNonNullExpression(node)
  ) {
    return isMetadataValue(node.expression);
  }
  if (isPropertyAccessExpression(node)) {
    return isMetadataValue(node.expression);
  }
  if (isArrayLiteralExpression(node)) {
    return node.elements.every(isMetadataValue);
  }
  if (isConditionalExpression(node)) {
    return (
      isMetadataValue(node.condition) &&
      isMetadataValue(node.whenTrue) &&
      isMetadataValue(node.whenFalse)
    );
  }
  return false;
}

function validateMetadata(attributes: JsxAttributes): void {
  for (const property of attributes.properties) {
    if (
      !isJsxAttribute(property) ||
      !isIdentifier(property.name) ||
      !metadataProps.has(property.name.text)
    ) {
      throw new Error(
        "Only demo metadata props can be erased; move keys, refs, layout and spread props onto application elements."
      );
    }
    const value = property.initializer;
    if (
      value &&
      !isStringLiteral(value) &&
      (!isJsxExpression(value) ||
        !value.expression ||
        !isMetadataValue(value.expression))
    ) {
      throw new Error(
        "Metadata must be a value or lazy supplier, not an eager operation."
      );
    }
  }
}

// Only the explicit demo import contract is erasable. This is not dead-code
// elimination, and must never remove application cache or Suspense boundaries.
export const eraseDemoInstrumentation = (target: string, source: string) =>
  Effect.try({
    catch: (error) =>
      new InvalidComposition({
        message: `Cannot remove demo instrumentation from ${target}: ${error instanceof Error ? error.message : String(error)}`,
      }),
    try: () => {
      if (!source.includes(demoArchitecturePackage)) {
        return source;
      }
      using api = new API();
      using parsed = api.createSourceFile(target, source, {
        scriptKind: ScriptKind.TSX,
      });
      const { sourceFile: file } = parsed;
      const diagnostics =
        api.transpileModule(source, {
          compilerOptions: {
            jsx: JsxEmit.Preserve,
            target: ScriptTarget.ESNext,
          },
          fileName: target,
          reportDiagnostics: true,
        }).diagnostics ?? [];
      // The native protocol exposes diagnostic categories as numbers.
      const errorCategory: number = DiagnosticCategory.Error;
      if (
        diagnostics.some((diagnostic) => diagnostic.category === errorCategory)
      ) {
        throw new Error("Invalid source syntax.");
      }
      const bindings = new Map<string, "boundary" | "toolbar">();
      const allowed = new Set<Node>();
      const edits: Edit[] = [];
      for (const statement of file.statements) {
        if (
          !isImportDeclaration(statement) ||
          !isStringLiteral(statement.moduleSpecifier)
        ) {
          continue;
        }
        const moduleName = statement.moduleSpecifier.text;
        if (!isDemoModule(moduleName)) {
          continue;
        }
        if (
          moduleName === `${demoArchitecturePackage}/styles.css` &&
          !statement.importClause
        ) {
          allowed.add(statement.moduleSpecifier);
          edits.push({
            end: statement.end,
            start: statement.getStart(file),
            text: "",
          });
          continue;
        }
        const kind = importKind(moduleName);
        const clause = statement.importClause;
        if (
          !kind ||
          !clause ||
          clause.name ||
          clause.phaseModifier === SyntaxKind.TypeKeyword ||
          !clause.namedBindings ||
          !isNamedImports(clause.namedBindings)
        ) {
          throw new Error(
            "Use named imports from the demo boundary or toolbar module."
          );
        }
        for (const element of clause.namedBindings.elements) {
          if (/^[a-z]/u.test(element.name.text)) {
            throw new Error(
              "Demo import aliases must use component names, not lowercase HTML tag names."
            );
          }
          const name =
            kind === "boundary"
              ? "ArchitectureBoundary"
              : "ArchitectureToolbar";
          if (
            (element.propertyName ?? element.name).text !== name ||
            element.isTypeOnly
          ) {
            throw new Error(
              "Demo types and helpers must not enter application interfaces."
            );
          }
          bindings.set(element.name.text, kind);
          allowed.add(element.name);
          if (element.propertyName) {
            allowed.add(element.propertyName);
          }
        }
        allowed.add(statement.moduleSpecifier);
        edits.push({
          end: statement.end,
          start: statement.getStart(file),
          text: "",
        });
      }
      const visit = (
        node: Node,
        inJsxChildren = false,
        canSplice = false
      ): void => {
        if (
          isJsxElement(node) &&
          isIdentifier(node.openingElement.tagName) &&
          bindings.get(node.openingElement.tagName.text) === "boundary"
        ) {
          validateMetadata(node.openingElement.attributes);
          allowed.add(node.openingElement.tagName);
          allowed.add(node.closingElement.tagName);
          const children = node.children.filter(
            (child) =>
              !(
                isJsxText(child) &&
                child.containsOnlyTriviaWhiteSpaces &&
                /[\r\n]/u.test(child.text)
              )
          );
          const child = children.length === 1 ? children[0] : undefined;
          // Outside JSX, a lone expression needs parentheses in place of its
          // JSX braces. Keep comments and recursively unwrap nested boundaries.
          if (
            !inJsxChildren &&
            child &&
            isJsxExpression(child) &&
            child.expression &&
            !child.dotDotDotToken
          ) {
            edits.push(
              {
                start: node.getStart(file),
                end: child.getStart(file) + 1,
                text: "(",
              },
              { start: child.end - 1, end: node.end, text: ")" }
            );
            visit(child.expression);
            return;
          }
          const lastChild = children.at(-1);
          const singleElement =
            child !== undefined &&
            (isJsxElement(child) ||
              isJsxSelfClosingElement(child) ||
              isJsxFragment(child));
          const elementChildren =
            children.length > 0 &&
            children.every(
              (element) =>
                isJsxElement(element) ||
                isJsxSelfClosingElement(element) ||
                isJsxFragment(element)
            );
          // Keep text token boundaries and the single-child contract of custom
          // components. Only element groups under intrinsic parents can flatten.
          const splice =
            inJsxChildren && (singleElement || (canSplice && elementChildren));
          // Parentheses preserve return/newline semantics when a single JSX
          // child becomes an expression. JSX parents accept siblings directly.
          let opening = "<>";
          let closing = "</>";
          if (splice) {
            opening = "";
            closing = "";
          } else if (singleElement && !inJsxChildren) {
            opening = "(";
            closing = ")";
          }
          edits.push(
            {
              end:
                splice && children[0] !== undefined
                  ? children[0].getStart(file)
                  : node.openingElement.end,
              start: node.openingElement.getStart(file),
              text: opening,
            },
            {
              end: node.closingElement.end,
              start:
                splice && lastChild !== undefined
                  ? lastChild.end
                  : node.closingElement.getStart(file),
              text: closing,
            }
          );
          for (const element of node.children) {
            visit(
              element,
              splice || !singleElement,
              splice ? canSplice : !singleElement
            );
          }
          return;
        }
        if (
          isJsxSelfClosingElement(node) &&
          isIdentifier(node.tagName) &&
          bindings.get(node.tagName.text) === "toolbar"
        ) {
          if (node.attributes.properties.length) {
            throw new Error(
              "The demo toolbar must not receive application props."
            );
          }
          allowed.add(node.tagName);
          edits.push({
            end: node.end,
            start: node.getStart(file),
            text: inJsxChildren ? "{null}" : "null",
          });
        }
        node.forEachChild((child) => {
          const childPosition =
            (isJsxElement(node) || isJsxFragment(node)) &&
            node.children.some((element) => element === child);
          const intrinsicParent =
            isJsxFragment(node) ||
            (isJsxElement(node) &&
              isIdentifier(node.openingElement.tagName) &&
              /^[a-z]/u.test(node.openingElement.tagName.text));
          visit(child, childPosition, childPosition && intrinsicParent);
        });
      };
      visit(file);
      const check = (node: Node): void => {
        if (
          (isStringLiteralLikeNode(node) || isTemplateHead(node)) &&
          isDemoModule(node.text) &&
          !allowed.has(node)
        ) {
          throw new Error(
            "Demo modules must use the supported static imports."
          );
        }
        if (
          isIdentifier(node) &&
          bindings.has(node.text) &&
          !allowed.has(node)
        ) {
          throw new Error(
            `Unsupported use of demo import ${node.text}. Use an explicit JSX boundary.`
          );
        }
        node.forEachChild(check);
      };
      check(file);
      edits.push(...metadataImportEdits(api, file, edits));
      let output = source;
      const descendingPosition = Order.mapInput(
        Order.Number,
        (edit: Edit) => -edit.start
      );
      for (const edit of EffectArray.sort(edits, descendingPosition)) {
        output =
          output.slice(0, edit.start) + edit.text + output.slice(edit.end);
      }
      return output;
    },
  });
