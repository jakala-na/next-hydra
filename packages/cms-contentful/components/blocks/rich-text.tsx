import { graphql } from "../../graphql";
import type { ResultOf } from "../../graphql";
import type { ComponentBaseProps } from "../types";

export const RichText = graphql(`
  fragment RichText on RichTextBlock @_unmask {
    __typename
    sys {
      id
    }
    body {
      json
    }
  }
`);

export function RichTextBlock({
  data,
  livePreviewHelper,
  renderRichText,
}: ComponentBaseProps<ResultOf<typeof RichText>>) {
  return (
    <div className="prose container" {...livePreviewHelper?.getProps("body")}>
      {renderRichText(data.body)}
    </div>
  );
}
RichTextBlock.fragment = RichText;
