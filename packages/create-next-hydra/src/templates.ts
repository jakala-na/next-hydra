import { Array as EffectArray, Effect, Order, Schema } from "effect";
import type { PlatformError } from "effect";
import { format } from "oxfmt";
import type { RegistryItem } from "shadcn/schema";

import { InvalidComposition } from "./errors.ts";
import { relativeFile } from "./files.ts";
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
      "string-array",
    ])
  ),
  source: Schema.NonEmptyString,
  target: Schema.NonEmptyString,
});
export const TemplateDefinition = Schema.Struct({
  slotBindings: Schema.optionalKey(Schema.Array(Binding)),
  templates: Schema.optionalKey(Schema.Array(Template)),
});
export type Template = typeof Template.Type;
export type Binding = typeof Binding.Type & { readonly owner: string };

export const readTemplateDefinitions = Effect.fn("Composition.templates")(
  function* (items: readonly RegistryItem[], published: ReadonlySet<string>) {
    const definitions = new Map<string, typeof TemplateDefinition.Type>();
    for (const item of items) {
      const definition = yield* Schema.decodeUnknownEffect(TemplateDefinition)(
        item.meta?.composition ?? {},
        { onExcessProperty: "error" }
      );
      if (published.has(item.name) && (definition.templates?.length ?? 0) > 0) {
        return yield* new InvalidComposition({
          message: `Published artifact ${item.name} cannot read source-only templates. Publish materialized files or bindings to templates owned by the source checkout.`,
        });
      }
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
      definitions.set(item.name, { slotBindings, templates });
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

export const renderTemplate = Effect.fn("Composition.renderTemplate")(
  function* (
    template: Template,
    bindings: readonly Binding[],
    source: string,
    readSource?: (
      file: string
    ) => Effect.Effect<string, InvalidComposition | PlatformError.PlatformError>
  ) {
    const selected = orderBindings(bindings);
    const imports = selected.filter(
      (binding) => template.slots[binding.slot] !== "string-array"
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
      imports.push(`${binding.export}${binding.as ? ` as ${binding.as}` : ""}`);
      importsByModule.set(binding.module, imports);
    }
    const context: TemplateContext = {
      enabled: {},
      imports: [...importsByModule]
        .map(
          ([module, imports]) =>
            `import { ${imports.join(", ")} } from ${JSON.stringify(module)};`
        )
        .join("\n"),
      slots: {},
    };
    for (const [slot, kind] of Object.entries(template.slots)) {
      const slotBindings = selected.filter((binding) => binding.slot === slot);
      if (kind === "string-array") {
        const values = new Set<string>();
        for (const binding of slotBindings) {
          if (!readSource || binding.as) {
            return yield* new InvalidComposition({
              message: `String-array slots require a source reader and cannot alias exports: ${template.target}#${slot}`,
            });
          }
          const definitionPath = yield* relativeFile(binding.module);
          const strings = yield* readStringArray(
            definitionPath,
            binding.export,
            yield* readSource(definitionPath)
          );
          for (const value of strings) {
            values.add(value);
          }
        }
        context.enabled[slot] = values.size > 0;
        context.slots[slot] =
          `[${[...values].map((value) => JSON.stringify(value)).join(", ")}] as const`;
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
    const formatted = yield* Effect.tryPromise({
      catch: () =>
        new InvalidComposition({ message: `Cannot format ${template.target}` }),
      try: async () =>
        await format(template.target, content, {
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
