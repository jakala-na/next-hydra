import { ContentfulLivePreview } from "@contentful/live-preview";
import type { LivePreviewProps } from "@repo/design-system/lib/types";

export type Inspector = (
  id: string,
  field: string,
  target?: "Entry" | "Asset"
) => Record<string, string>;

export function inspectorFor(locale: string): Inspector {
  return (id, fieldId, target) => ({
    ...ContentfulLivePreview.getProps(
      target === "Asset"
        ? { assetId: id, fieldId, locale }
        : { entryId: id, fieldId, locale }
    ),
  });
}

export function entryLivePreview(id: string, inspect?: Inspector) {
  if (!inspect) {
    return;
  }
  const getProps = (field: string) => inspect(id, field);
  return {
    getProps,
    getUIProps<K extends string>(mapping: Record<K, string>, root = "title") {
      const props = Object.entries<string>(mapping).map(([key, field]) => [
        key,
        getProps(field),
      ]);
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: Object.fromEntries loses the mapping keys, which are preserved one-to-one.
      return {
        ...Object.fromEntries(props),
        root: getProps(root),
      } as LivePreviewProps<K[]>;
    },
  };
}

export type LivePreviewHelper = NonNullable<
  ReturnType<typeof entryLivePreview>
>;
