import { CategoryId } from "@repo/commerce-core/product";
import { Option, Schema } from "effect";

/** Commerce category references selected in the Contentstack custom field. */
const CommerceCategoryField = Schema.Struct({
  data: Schema.Array(Schema.Struct({ id: CategoryId })),
});

/**
 * `None` means a present CMS value is invalid. `Some(undefined)` means the CMS
 * entry has no category selection.
 */
export const decodeCommerceCategoryId = (
  value: unknown
): Option.Option<CategoryId | undefined> => {
  if (value === null || value === undefined || value === "") {
    return Option.some(undefined);
  }

  return Schema.decodeUnknownOption(CategoryId)(value).pipe(
    Option.orElse(() =>
      Schema.decodeUnknownOption(CommerceCategoryField)(value).pipe(
        Option.map((field) => field.data[0]?.id)
      )
    )
  );
};
