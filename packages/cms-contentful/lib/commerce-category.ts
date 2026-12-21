import { CategoryId as CategoryIdSchema } from "@repo/commerce-core/product";
import type { CategoryId } from "@repo/commerce-core/product";
import { Option, Schema } from "effect";

const isUnselected = Schema.is(
  Schema.Union([
    Schema.Null,
    Schema.Undefined,
    Schema.String.check(Schema.isPattern(/^\s*$/u)),
  ])
);

/**
 * `None` means a present CMS value is invalid. `Some(undefined)` means Contentful
 * has no category selection and commerce should not apply a category filter.
 */
export function decodeCommerceCategoryId(
  value: unknown
): Option.Option<CategoryId | undefined> {
  if (isUnselected(value)) {
    return Option.some(undefined);
  }

  return Schema.decodeUnknownOption(CategoryIdSchema)(value);
}
