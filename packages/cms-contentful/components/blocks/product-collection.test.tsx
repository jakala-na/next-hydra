import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { ResultOf } from "../../graphql";
import {
  entryLivePreview,
  inspectorFor,
} from "../../lib/utils/live-preview-helper";
import { productGridProps } from "./dynamic-product-collection";
import { PreviewProductCollection } from "./preview-product-collection";
import type { ProductCollectionBlock } from "./product-collection-fragment";

const data: ResultOf<typeof ProductCollectionBlock> = {
  __typename: "DynamicProductCollection",
  body: null,
  limit: 6,
  productCategory: "native-category",
  sys: { id: "grid" },
  title: "Equipment",
};

describe("Contentful product collections", () => {
  it("passes the native category, locale and limit to the grid", () => {
    expect(productGridProps(data, "en-US")).toEqual({
      categoryId: "native-category",
      limit: 6,
      locale: "en-US",
    });
    expect(
      productGridProps({ ...data, limit: null, productCategory: null }, "en-US")
    ).toEqual({ categoryId: undefined, limit: 3, locale: "en-US" });
  });

  it("renders the server slot alongside inspector fields in preview", () => {
    const helper = entryLivePreview(data.sys.id, inspectorFor("en-US"));
    const html = renderToStaticMarkup(
      <PreviewProductCollection
        data={data}
        livePreviewProps={helper?.getUIProps({
          description: "body",
          products: "productCategory",
          title: "title",
        })}
        locale="en-US"
        description={<p>Collection description</p>}
      >
        <span>Products</span>
      </PreviewProductCollection>
    );
    expect(html).toContain("Products");
    expect(html).toContain("Collection description");
    expect(html).toContain('data-contentful-field-id="productCategory"');
  });
});
