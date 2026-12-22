import assert from "node:assert/strict";
import { register } from "node:module";
// oxlint-disable-next-line vitest/no-import-node-test -- The docs package runs this suite with node --test.
import { test } from "node:test";

import * as twoslash from "fumadocs-twoslash/ui";
import defaults from "fumadocs-ui/mdx";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

register("fumadocs-mdx/node/loader", import.meta.url);

await test("the testimonial block shows the inferred fields and editor completions", async () => {
  const { default: Tutorial } =
    await import("../content/docs/cookbook/add-component.mdx");
  const html = renderToStaticMarkup(
    createElement(Tutorial, { components: { ...defaults, ...twoslash } })
  );
  const text = html.replaceAll(/<[^>]+>/gu, "");

  assert.ok(text.includes("customerName: string;"));
  assert.ok(text.includes("company: string | null;"));
  assert.ok(html.includes("twoslash-completion-list"));
  assert.ok(html.includes("line highlighted"));
});
