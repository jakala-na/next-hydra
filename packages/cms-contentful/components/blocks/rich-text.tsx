import type { ResultOf } from "../../graphql";
import type { ComponentBaseProps } from "../types";
import { RichText } from "./rich-text-fragment";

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
