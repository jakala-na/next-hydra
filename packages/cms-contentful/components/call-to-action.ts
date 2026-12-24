import type { ResultOf } from "../graphql";
import { linkHref } from "../lib/fields";
import type { CallToActionFields } from "./call-to-action-fragment";

export function callToAction(
  action: ResultOf<typeof CallToActionFields> | null | undefined
) {
  const title = action?.label?.trim();
  const path = action?.internalContent?.path;
  const href =
    path && /^\/(?![\\/])/u.test(path)
      ? path
      : linkHref.safeParse(action?.externalUrl).data;
  if (!title || !href || href.includes("\\")) {
    return;
  }
  return { href, title };
}
