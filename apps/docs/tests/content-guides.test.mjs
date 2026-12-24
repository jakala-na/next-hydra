import assert from "node:assert/strict";
import { register } from "node:module";
// oxlint-disable-next-line vitest/no-import-node-test -- The docs package runs this suite with node --test.
import { test } from "node:test";

import * as twoslash from "fumadocs-twoslash/ui";
import { Tab, Tabs } from "fumadocs-ui/components/tabs";
import defaults from "fumadocs-ui/mdx";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { guideMarkdown } from "../lib/guide-markdown.ts";

register("fumadocs-mdx/node/loader", import.meta.url);

const { default: Tutorial, _markdown } =
  await import("../content/docs/learn/add-component.mdx?collection=docs");
const fetching =
  await import("../content/docs/learn/fetching-content.mdx?collection=docs");
const gettingStarted =
  await import("../content/docs/getting-started.mdx?collection=docs");

function renderGuide(Guide) {
  const html = renderToStaticMarkup(
    createElement(Guide, {
      components: {
        ...defaults,
        ...twoslash,
        Tab,
        Tabs,
      },
    })
  );
  const text = html.replaceAll(/<[^>]+>/gu, "");
  const completions = Array.from(
    html.matchAll(
      /<ul class="twoslash-completion-list[^"]*">(?<items>[\s\S]*?)<\/ul>/gu
    ),
    ({ groups }) => groups.items.replaceAll(/<[^>]+>/gu, "")
  );
  return { completions, html, text };
}

await test("the collection examples show the article fields inferred for each CMS", () => {
  const { completions, text } = renderGuide(fetching.default);
  assert.equal(completions.length, 3);
  assert.ok(completions[0].includes("path"));
  assert.ok(completions[1].includes("url"));
  assert.ok(completions[2].includes("summary"));
  assert.ok(completions.every((fields) => fields.includes("title")));
  assert.ok(text.includes("summary: string;"));
  assert.ok(text.includes("path: string | null;"));
  assert.ok(text.includes("url: string | null;"));
});

await test("the collection queries and fragment are readable in Markdown", () => {
  const markdown = guideMarkdown(fetching._markdown);
  for (const field of [
    "path_exists",
    "url_exists",
    "langcode: $langcode",
    "...DrupalArticleTeaser",
  ]) {
    assert.ok(markdown.includes(field));
  }
  assert.doesNotMatch(
    markdown,
    /@filename:|---cut---|twoslash|\[!code|<Tab|\/\/ *\^[?|]/u
  );
});

await test("the component lesson shows the shared view and each CMS's fields", () => {
  const { completions, html, text } = renderGuide(Tutorial);
  assert.ok(text.includes("function Testimonial("));
  assert.ok(text.includes("quote: ReactNode;"));
  assert.ok(text.includes("customerName: string | null;"));
  assert.ok(text.includes("customer_name: string | null;"));
  assert.ok(text.includes("CanvasComponentProps"));
  assert.ok(text.includes("company: string | null;"));
  assert.equal(completions.length, 2);
  for (const [index, name] of ["customerName", "customer_name"].entries()) {
    assert.ok(completions[index].includes(name));
    assert.ok(completions[index].includes("company"));
    assert.ok(completions[index].includes("quote"));
  }
  assert.ok(html.includes("line highlighted"));
});

await test("the setup and component guides use the same CMS choices in Markdown", () => {
  for (const page of [gettingStarted._markdown, fetching._markdown, _markdown]) {
    const markdown = guideMarkdown(page);
    for (const label of ["Contentful", "Contentstack", "Drupal"]) {
      assert.ok(markdown.includes(`### ${label}\n`));
    }
    assert.doesNotMatch(markdown, /<Tab/u);
  }
});

await test("the Markdown export keeps the visible component code", () => {
  const markdown = guideMarkdown(_markdown);
  const blocks = Array.from(
    markdown.matchAll(
      /^```tsx title="testimonial\.tsx"\n(?<source>[\s\S]*?)^```$/gmu
    ),
    ({ groups }) => groups.source
  );
  assert.equal(blocks.length, 2);
  for (const block of blocks) {
    assert.ok(block.includes('import { graphql } from "../../graphql";'));
    assert.ok(block.includes("export const TestimonialBlock = graphql("));
    assert.ok(block.includes("export function Testimonial("));
    assert.ok(block.includes("ResultOf<typeof TestimonialBlock>"));
  }
  assert.ok(
    blocks.some((block) => block.includes("author={data.customerName}"))
  );
  assert.ok(
    blocks.some((block) => block.includes("author={data.customer_name}"))
  );
  assert.ok(markdown.includes("author={customerName}"));
  assert.ok(markdown.includes('CanvasComponentProps<"testimonial">'));
  assert.doesNotMatch(
    markdown,
    /@filename:|@include:|---cut---|twoslash|\[!code|<Tab/u
  );
});
