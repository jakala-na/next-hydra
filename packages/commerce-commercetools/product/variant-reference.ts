import { ProductId, VariantId } from "@repo/commerce-core/product/identity";
import { Option, Schema } from "effect";

const prefix = "ctv1.";
const referenceSchema = Schema.StringFromBase64Url.pipe(
  Schema.decodeTo(
    Schema.fromJsonString(
      Schema.Struct({
        productId: ProductId,
        variantId: Schema.Int.check(
          Schema.isGreaterThan(0),
          Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER)
        ),
      })
    )
  )
);

/** Native variant numbers are only unique within their product. */
export const variantReference = (
  productId: string,
  variantId: number
): VariantId =>
  VariantId.make(
    `${prefix}${Schema.encodeSync(referenceSchema)({
      productId: ProductId.make(productId),
      variantId,
    })}`
  );

/** Only this provider interprets the public purchasable reference. */
export const resolveVariantReference = (reference: VariantId) =>
  reference.startsWith(prefix)
    ? Schema.decodeOption(referenceSchema)(reference.slice(prefix.length))
    : Option.none<typeof referenceSchema.Type>();
