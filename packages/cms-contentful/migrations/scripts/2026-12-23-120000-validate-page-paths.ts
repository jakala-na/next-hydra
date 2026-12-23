import type { IValidation } from "contentful-migration";

import type { SchemaMigration } from "../types";

// Contentful uses RE2. Keep these rules self-contained for checksummed migration history.
const segment = String.raw`[^/?#%\\\x00-\x1f\x7f]+`;
const pattern = `^/(${segment}(/${segment})*)?$`;
const prohibited = String.raw`(^/api(/|$)|/\.{1,2}(/|$)|\s$)`;

export const up: SchemaMigration = (migration, schema) => {
  for (const id of ["article", "landingPage"]) {
    const field = schema.get(id)?.fields.find((item) => item.id === "path");
    if (
      !field ||
      field.type !== "Symbol" ||
      !field.localized ||
      !field.required
    ) {
      throw new Error(
        `Expected a required localized short text field at ${id}.path.`
      );
    }
    const rules: IValidation[] = [...(field.validations ?? [])];
    for (const [name, expected] of [
      ["regexp", pattern],
      ["prohibitRegexp", prohibited],
    ] as const) {
      const existing = rules.find((rule) => rule[name])?.[name];
      if (existing) {
        if (existing.pattern !== expected || existing.flags) {
          throw new Error(
            `Review the existing ${name} validation on ${id}.path before migrating.`
          );
        }
      } else {
        rules.push({ [name]: { pattern: expected } });
      }
    }
    if (!rules.some((rule) => rule.unique)) {
      rules.push({ unique: true });
    }
    if (rules.length !== field.validations?.length) {
      migration.editContentType(id).editField("path").validations(rules);
    }
  }
};
