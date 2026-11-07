import { graphql, readFragment } from "../../graphql";
import type { FragmentOf } from "../../graphql";
import { renderRichText } from "../../lib/utils/rich-text-utils";
import type { ComponentBaseProps } from "../../types";

export const RichTextFragment = graphql(
  "fragment RichTextContent on RichText { body { json } }"
);
export function RichText(
  props: { data: FragmentOf<typeof RichTextFragment> } & ComponentBaseProps
) {
  const data = readFragment(RichTextFragment, props.data);
  return (
    <div {...props.livePreviewHelper?.getUIProps({ body: "body" })}>
      {renderRichText(data.body?.json)}
    </div>
  );
}
RichText.fragment = RichTextFragment;
export const RichTextBlock = graphql(
  "fragment RichTextBlock on LandingPageComponents @_unmask { ... on LandingPageComponentsRichText { rich_text { __typename ...RichTextContent } } }",
  [RichTextFragment]
);
