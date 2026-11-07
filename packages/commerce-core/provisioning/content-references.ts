import { readFileSync, writeFileSync } from "node:fs";

import { Console, Effect, Option, Schema } from "effect";
import type { Effect as EffectType } from "effect";
import { Command, Flag, CliError } from "effect/cli";

const CatalogKeys = Schema.Struct({
  categories: Schema.Array(Schema.Struct({ key: Schema.NonEmptyString })),
});
/** A non-secret handoff from the selected commerce provider to CMS data setup. */
export const makeContentReferencesCommand = <E, R>(
  read: (
    keys: readonly string[]
  ) => EffectType.Effect<Readonly<Record<string, string>>, E, R>
) =>
  Command.make(
    "references",
    {
      catalog: Flag.String("catalog"),
      output: Flag.String("output").pipe(Flag.optional),
    },
    ({ catalog, output }) =>
      Effect.gen(function* () {
        const source = yield* Effect.try({
          try: () =>
            Schema.decodeUnknownSync(CatalogKeys)(
              JSON.parse(readFileSync(catalog, "utf8"))
            ),
          catch: (cause) =>
            new CliError.UserError({
              cause,
              userMessage: "Read the validated catalog JSON with --catalog.",
            }),
        });
        const categories = yield* read(
          source.categories.map((item) => item.key)
        );
        const text = JSON.stringify({ categories }, null, 2) + "\n";
        if (Option.isSome(output))
          yield* Effect.try({
            try: () => writeFileSync(output.value, text),
            catch: (cause) => new CliError.UserError({ cause }),
          });
        else yield* Console.log(text);
      }).pipe(Effect.mapError((cause) => new CliError.UserError({ cause })))
  ).pipe(
    Command.withDescription(
      "Resolve imported category source keys into a CMS reference file"
    )
  );
