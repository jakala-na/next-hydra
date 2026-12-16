import { Array as EffectArray, Effect, Order, Schema } from "effect";
import type { PlatformError } from "effect";
import { format } from "oxfmt";
import type { RegistryItem } from "shadcn/schema";
import ts from "typescript";

import { InvalidComposition } from "./errors.ts";
import { relativeFile } from "./files.ts";
import { mergeJsonObjects, parseJsonObject } from "./json-template.ts";
import { readStringArray } from "./literal-definitions.ts";
import { parseTemplate, renderParsedTemplate } from "./template-language.ts";
import type { TemplateContext } from "./template-language.ts";

const Identifier = Schema.String.check(Schema.isPattern(/^[A-Za-z_$][\w$]*$/u));
export const Binding = Schema.Struct({
  as: Schema.optionalKey(Identifier),
  export: Identifier,
  module: Schema.NonEmptyString,
  order: Schema.optionalKey(Schema.Int),
  slot: Schema.NonEmptyString,
  target: Schema.NonEmptyString,
});
const Template = Schema.Struct({
  slots: Schema.Record(
    Schema.String,
    Schema.Literals([
      "members",
      "wrapper",
      "element",
      "call",
      "factory",
      "graphql",
      "json-object",
      "string-array",
      "string-lines",
    ])
  ),
  source: Schema.NonEmptyString,
  target: Schema.NonEmptyString,
});
export const TemplateDefinition = Schema.Struct({
  messageDirectory: Schema.optionalKey(Schema.NonEmptyString),
  slotBindings: Schema.optionalKey(Schema.Array(Binding)),
  templates: Schema.optionalKey(Schema.Array(Template)),
});
export type Template = typeof Template.Type;
export type Binding = typeof Binding.Type & { readonly owner: string };

export const isLiteralSlot = (kind: Template["slots"][string] | undefined) =>
  kind === "string-array" || kind === "string-lines" || kind === "json-object";

export const readTemplateDefinitions = Effect.fn("Composition.templates")(
  function* (items: readonly RegistryItem[]) {
    const definitions = new Map<string, typeof TemplateDefinition.Type>();
    for (const item of items) {
      const definition = yield* Schema.decodeUnknownEffect(TemplateDefinition)(
        item.meta?.composition ?? {},
        { onExcessProperty: "error" }
      );
      const slotBindings = [];
      for (const binding of definition.slotBindings ?? []) {
        slotBindings.push({
          ...binding,
          target: yield* relativeFile(binding.target),
        });
      }
      const templates = [];
      for (const template of definition.templates ?? []) {
        templates.push({
          ...template,
          source: yield* relativeFile(template.source),
          target: yield* relativeFile(template.target),
        });
      }
      definitions.set(item.name, {
        ...(definition.messageDirectory
          ? {
              messageDirectory: yield* relativeFile(
                definition.messageDirectory
              ),
            }
          : {}),
        slotBindings,
        templates,
      });
    }
    return definitions;
  }
);

export const orderBindings = (
  bindings: readonly Binding[]
): readonly Binding[] =>
  EffectArray.sort(
    bindings,
    (a: Binding, b: Binding) =>
      Order.Number(a.order ?? 0, b.order ?? 0) ||
      Order.String(a.owner, b.owner) ||
      Order.String(a.export, b.export)
  );

const isDirective = (statement: ts.Statement) =>
  ts.isExpressionStatement(statement) &&
  ts.isStringLiteral(statement.expression);

/**
 * Moves imports above the statements they follow. A template can keep an import
 * beside the code in the same condition, so selection removes both.
 */
function hoistImports(file: string, content: string): string {
  const source = ts.createSourceFile(
    file,
    content,
    ts.ScriptTarget.Latest,
    true
  );
  const first = source.statements.findIndex(
    (statement) => !ts.isImportDeclaration(statement) && !isDirective(statement)
  );
  const start = source.statements[first];
  if (start === undefined) {
    return content;
  }
  const imports = source.statements
    .slice(first)
    .filter((statement) => ts.isImportDeclaration(statement));
  const body: string[] = [];
  let position = start.getFullStart();
  for (const statement of imports) {
    body.push(content.slice(position, statement.getStart()));
    position = statement.getEnd();
  }
  return [
    content.slice(0, start.getFullStart()),
    ...imports.map((statement) => statement.getText()),
    body.join("") + content.slice(position),
  ].join("\n");
}

type ReadSource = (
  file: string,
  owner: string
) => Effect.Effect<string, InvalidComposition | PlatformError.PlatformError>;

const renderJsonTemplate = Effect.fn("Composition.renderJsonTemplate")(
  function* (
    template: Template,
    bindings: readonly Binding[],
    source: string,
    readSource?: ReadSource
  ) {
    if (
      Object.values(template.slots).length !== 1 ||
      !template.target.endsWith(".json")
    ) {
      return yield* new InvalidComposition({
        message: `A json-object slot must be the only slot in a JSON template: ${template.target}`,
      });
    }
    const catalog = yield* Effect.try({
      try: () => parseJsonObject(source, template.source),
      catch: (error) => new InvalidComposition({ message: String(error) }),
    });
    for (const binding of bindings) {
      if (!readSource || binding.as || binding.export !== "default") {
        return yield* new InvalidComposition({
          message: `JSON bindings require a source reader and a default export without an alias: ${template.target}#${binding.slot}`,
        });
      }
      const file = yield* relativeFile(binding.module);
      const content = yield* readSource(file, binding.owner);
      yield* Effect.try({
        try: () => {
          mergeJsonObjects(catalog, parseJsonObject(content, file), file);
        },
        catch: (error) => new InvalidComposition({ message: String(error) }),
      });
    }
    return `${JSON.stringify(catalog, null, 2)}\n`;
  }
);

export const renderTemplate = Effect.fn("Composition.renderTemplate")(
  function* (
    template: Template,
    bindings: readonly Binding[],
    source: string,
    readSource?: ReadSource
  ) {
    const selected = orderBindings(bindings);
    if (Object.values(template.slots).includes("json-object")) {
      return yield* renderJsonTemplate(template, selected, source, readSource);
    }
    const text = Object.values(template.slots).includes("string-lines");
    if (
      text &&
      Object.values(template.slots).some((slot) => slot !== "string-lines")
    ) {
      return yield* new InvalidComposition({
        message: `A text template accepts only string-lines slots: ${template.target}`,
      });
    }
    const imports = selected.filter(
      (binding) => !isLiteralSlot(template.slots[binding.slot])
    );
    const locals = imports.map((binding) => binding.as ?? binding.export);
    if (new Set(locals).size !== locals.length) {
      return yield* new InvalidComposition({
        message: `Conflicting imports for ${template.target}`,
      });
    }
    const importsByModule = new Map<string, string[]>();
    for (const binding of imports) {
      const imports = importsByModule.get(binding.module) ?? [];
      const renamed = binding.as !== undefined && binding.as !== binding.export;
      imports.push(
        renamed ? `${binding.export} as ${binding.as}` : binding.export
      );
      importsByModule.set(binding.module, imports);
    }
    const context: TemplateContext = {
      enabled: {},
      // Each statement ends its paragraph. Formatting merges the blank lines
      // between imports and keeps the one before the code that follows them.
      imports: [...importsByModule]
        .map(
          ([module, imports]) =>
            `import { ${imports.join(", ")} } from ${JSON.stringify(module)};\n\n`
        )
        .join(""),
      slots: {},
    };
    for (const [slot, kind] of Object.entries(template.slots)) {
      const slotBindings = selected.filter((binding) => binding.slot === slot);
      if (kind === "string-array" || kind === "string-lines") {
        const values = new Set<string>();
        for (const binding of slotBindings) {
          if (!readSource || binding.as) {
            return yield* new InvalidComposition({
              message: `Literal string slots require a source reader and cannot alias exports: ${template.target}#${slot}`,
            });
          }
          const definitionPath = yield* relativeFile(binding.module);
          const strings = yield* readStringArray(
            definitionPath,
            binding.export,
            yield* readSource(definitionPath, binding.owner)
          );
          for (const value of strings) {
            values.add(value);
          }
        }
        context.enabled[slot] = values.size > 0;
        context.slots[slot] =
          kind === "string-lines"
            ? [...values].join("\n")
            : `[${[...values].map((value) => JSON.stringify(value)).join(", ")}] as const`;
        continue;
      }
      const entries = slotBindings.map(
        (binding) => binding.as ?? binding.export
      );
      if (kind === "element" && entries.length > 1) {
        return yield* new InvalidComposition({
          message: `${template.target}#${slot} accepts at most one element`,
        });
      }
      context.enabled[slot] = entries.length > 0;
      if (kind === "wrapper" || kind === "call") {
        context.slots[slot] = {
          close: EffectArray.reverse(entries)
            .map((name) => (kind === "wrapper" ? `</${name}>` : ")"))
            .join(""),
          open: entries
            .map((name) => (kind === "wrapper" ? `<${name}>` : `${name}(`))
            .join(""),
        };
      } else if (kind === "graphql") {
        context.slots[slot] = {
          documents: entries.join(", "),
          spreads: slotBindings
            .map((binding) => `...${binding.export}`)
            .join("\n"),
        };
      } else {
        context.slots[slot] = entries
          .map((name) => {
            if (kind === "element") {
              return `<${name} />`;
            }
            if (kind === "factory") {
              return `${name}()`;
            }
            return name;
          })
          .join(", ");
      }
    }
    const content = yield* Effect.try({
      catch: (error) => new InvalidComposition({ message: String(error) }),
      try: () => renderParsedTemplate(parseTemplate(template, source), context),
    });
    if (text) {
      return content;
    }
    const formatted = yield* Effect.tryPromise({
      catch: () =>
        new InvalidComposition({ message: `Cannot format ${template.target}` }),
      try: async () =>
        await format(template.target, hoistImports(template.target, content), {
          printWidth: 80,
          sortImports: {
            ignoreCase: true,
            newlinesBetween: true,
            order: "asc",
          },
          trailingComma: "es5",
        }),
    });
    if (formatted.errors.length) {
      return yield* new InvalidComposition({
        message: `Invalid rendered source: ${template.target}`,
      });
    }
    return formatted.code;
  }
);
