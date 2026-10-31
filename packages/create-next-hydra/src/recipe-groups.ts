import { Schema } from "effect";

export const RecipeSelections = Schema.Record(
  Schema.NonEmptyString,
  Schema.Array(Schema.NonEmptyString)
);
export type RecipeSelections = typeof RecipeSelections.Type;

export const RecipeGroup = Schema.Struct({
  autoSelectSingle: Schema.optionalKey(Schema.Boolean),
  choices: Schema.NonEmptyArray(
    Schema.Struct({
      value: Schema.NonEmptyString,
      title: Schema.NonEmptyString,
      recipe: Schema.NonEmptyString,
      description: Schema.optionalKey(Schema.NonEmptyString),
    })
  ),
  id: Schema.NonEmptyString,
  max: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  min: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  order: Schema.Int,
  title: Schema.NonEmptyString,
});
export type RecipeGroup = typeof RecipeGroup.Type;

/** Group IDs are opaque keys, including names inherited by ordinary objects. */
export const recipeValues = (
  selections: RecipeSelections | undefined,
  id: string
): readonly string[] | undefined =>
  selections !== undefined && Object.hasOwn(selections, id)
    ? selections[id]
    : undefined;
