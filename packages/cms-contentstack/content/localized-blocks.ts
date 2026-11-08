import type { ContentBlock } from "@repo/cms-core";
import { Schema } from "effect";

const BlockMetadata = Schema.Struct({ uid: Schema.NonEmptyString });

/** CMA localized updates must preserve inheritance of non-localizable fields. */
export function localizedBlockMetadata(
  input: unknown,
  block: ContentBlock | undefined
) {
  const { uid } = Schema.decodeUnknownSync(BlockMetadata)(input);
  return block?.type === "product-collection"
    ? { uid, non_localizable_content: true }
    : { uid };
}
