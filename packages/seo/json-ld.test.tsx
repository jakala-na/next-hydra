import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { JsonLd } from "./json-ld";

describe(JsonLd, () => {
  it("keeps content from closing the script tag", () => {
    const name = "</script><script>alert(1)</script>";
    const html = renderToStaticMarkup(
      <JsonLd
        code={{ "@context": "https://schema.org", "@type": "Product", name }}
      />
    );
    const json = /^<script[^>]*>(?<json>[^<]*)<\/script>$/u.exec(html)?.groups
      ?.json;
    expect(JSON.parse(json ?? "")).toMatchObject({ name });
  });
});
