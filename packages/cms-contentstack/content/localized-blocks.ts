import { Schema } from "effect";

const BlockMetadata = Schema.Struct({
  non_localizable_content: Schema.optionalKey(Schema.Boolean),
  uid: Schema.NonEmptyString,
});

/** Preserve the master block identity and any inheritance metadata from the CMA. */
export function localizedBlockMetadata(input: unknown) {
  return Schema.decodeUnknownSync(BlockMetadata)(input);
}
