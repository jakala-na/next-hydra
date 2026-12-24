import { Effect } from "effect";
import { format } from "oxfmt";
import type { FormatConfig } from "oxfmt";

import { InvalidComposition } from "./errors.ts";

// The options of the format configuration an application receives that affect
// generated files, so a new project passes its own format check.
const applicationFormat: FormatConfig = {
  printWidth: 80,
  sortImports: {
    ignoreCase: true,
    newlinesBetween: true,
    order: "asc",
  },
  trailingComma: "es5",
};

/** Formats a generated or edited file the way its application would. */
export const formatSource = Effect.fn("Composition.formatSource")(function* (
  target: string,
  source: string
) {
  const formatted = yield* Effect.tryPromise({
    catch: () => new InvalidComposition({ message: `Cannot format ${target}` }),
    try: async () => await format(target, source, applicationFormat),
  });
  if (formatted.errors.length > 0) {
    return yield* new InvalidComposition({
      message: `Invalid rendered source: ${target}`,
    });
  }
  return formatted.code;
});
