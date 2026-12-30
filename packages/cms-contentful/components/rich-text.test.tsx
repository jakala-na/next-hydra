import { NextIntlClientProvider } from "@repo/i18n";
import { getMessageCatalog } from "@repo/i18n/catalog";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type {
  ArticlePage,
  Block,
  LandingPage,
  References,
  InlineReference,
} from "../lib/content";
import { loadReferences, maxEmbedDepth } from "../lib/references";
import { inspectorFor } from "../lib/utils/live-preview-helper";
import { PageRenderer } from "./page-renderer";

const body = (...content: unknown[]) => ({
  json: { content, data: {}, nodeType: "document" },
});
const text = (value: string) => ({
  data: {},
  marks: [],
  nodeType: "text",
  value,
});
const paragraph = (...content: unknown[]) => ({
  content,
  data: {},
  nodeType: "paragraph",
});
const ref = (nodeType: string, id: string, label?: string) => ({
  content: label ? [text(label)] : [],
  data: {
    target: {
      sys: {
        id,
        linkType: nodeType.includes("asset") ? "Asset" : "Entry",
        type: "Link",
      },
    },
  },
  nodeType,
});
const embed = (id: string) => ref("embedded-entry-block", id);
const article = (...nodes: unknown[]): ArticlePage => ({
  __typename: "Article",
  body: body(...nodes),
  image: null,
  path: "/story",
  summary: null,
  sys: { id: "story" },
  title: "Story",
});
const block = (id: string, ...nodes: unknown[]): Block => ({
  __typename: "RichTextBlock",
  body: body(...nodes),
  sys: { id },
});
const asset: InlineReference = {
  __typename: "Asset",
  description: "Diagram",
  height: 40,
  sys: { id: "diagram" },
  title: null,
  url: "https://images.ctfassets.net/demo/diagram.png",
  width: 100,
};
const guide: InlineReference = {
  __typename: "LandingPage",
  path: "/guide",
  sys: { id: "guide" },
  title: "Guide",
};
const batch = (
  entries: NonNullable<References["entryCollection"]>["items"],
  assets: NonNullable<References["assetCollection"]>["items"] = []
): References => ({
  assetCollection: { items: assets },
  entryCollection: { items: entries },
});

describe("Contentful rich text", () => {
  it("resolves nested blocks and assets by ID, reuses sibling references and stops cycles", async () => {
    const page = article(embed("intro"), embed("intro"));
    const intro = block(
      "intro",
      embed("banner"),
      ref("embedded-asset-block", "diagram")
    );
    const hero: Block = {
      __typename: "Hero",
      actionsCollection: null,
      body: body(paragraph(text("Details")), embed("intro")),
      image: null,
      sys: { id: "banner" },
      tagline: null,
      title: "Nested hero",
    };
    const fetchBatch = vi
      .fn<Parameters<typeof loadReferences>[1]>()
      .mockResolvedValueOnce(batch([intro]))
      .mockResolvedValueOnce(batch([hero], [asset]));
    const references = await loadReferences(page, fetchBatch);
    expect(fetchBatch.mock.calls).toEqual([
      [{ assets: [], entries: ["intro"] }],
      [{ assets: ["diagram"], entries: ["banner"] }],
    ]);
    const html = renderToStaticMarkup(
      <NextIntlClientProvider
        locale="en-US"
        messages={getMessageCatalog("en-US")}
        timeZone="UTC"
      >
        <PageRenderer
          locale="en-US"
          page={page}
          references={references}
          localize={(path) => path}
          inspect={inspectorFor("en-US")}
        />
      </NextIntlClientProvider>
    );
    expect(html.match(/Nested hero/gu)).toHaveLength(2);
    expect(html).toMatch(
      /data-contentful-field-id="body" data-contentful-entry-id="intro".*data-contentful-field-id="title" data-contentful-entry-id="banner"/u
    );
    expect(html).toMatch(
      /data-contentful-field-id="body" data-contentful-entry-id="banner"[^>]*><p>Details<\/p>/u
    );
    expect(html).toMatch(
      /<img(?=[^>]*alt="Diagram")(?=[^>]*data-contentful-asset-id="diagram")/u
    );
  });

  it("localizes inline entries and labeled links in a landing page block and preserves unresolved labels", async () => {
    const page: LandingPage = {
      ...guide,
      componentsCollection: {
        items: [
          block(
            "copy",
            embed("missing"),
            paragraph(
              ref("embedded-entry-inline", "guide"),
              ref("entry-hyperlink", "guide", "Read more"),
              ref("entry-hyperlink", "unpublished", "Keep me"),
              ref("asset-hyperlink", "diagram", "Download"),
              {
                content: [text("Unsafe")],
                data: { uri: "data:text/html,unsafe" },
                nodeType: "hyperlink",
              },
              {
                content: [text("About")],
                data: { uri: "/about" },
                nodeType: "hyperlink",
              }
            )
          ),
        ],
      },
    };
    const references = await loadReferences(
      page,
      async () =>
        await Promise.resolve(
          batch([null, guide, { __typename: "Navigation" }], [asset])
        )
    );
    const html = renderToStaticMarkup(
      <PageRenderer
        locale="en-US"
        page={page}
        references={references}
        localize={(path) => `/en${path}`}
      />
    );
    expect(html).toContain('<a href="/en/guide">Guide</a>');
    expect(html).toContain('<a href="/en/guide">Read more</a>Keep me');
    expect(html).toContain(`<a href="${asset.url}">Download</a>`);
    expect(html).toContain('Unsafe<a href="/en/about">About</a>');
    expect(html).not.toMatch(/data:text|unpublished|missing|data-contentful/u);
  });

  it("batches over 100 distinct IDs and matches out-of-order results to their positions", async () => {
    const ids = Array.from({ length: 101 }, (_, index) => String(index));
    const page = article(...ids.map(embed));
    const fetchBatch = vi
      .fn<Parameters<typeof loadReferences>[1]>()
      .mockResolvedValueOnce(
        batch([
          block("99", paragraph(text("Middle"))),
          block("0", paragraph(text("First"))),
        ])
      )
      .mockResolvedValueOnce(batch([block("100", paragraph(text("Last")))]));
    const references = await loadReferences(page, fetchBatch);
    expect(fetchBatch.mock.calls).toEqual([
      [{ assets: [], entries: ids.slice(0, 100) }],
      [{ assets: [], entries: ["100"] }],
    ]);
    const html = renderToStaticMarkup(
      <PageRenderer
        locale="en-US"
        page={page}
        references={references}
        localize={(path) => path}
      />
    );
    expect(html).toMatch(/First.*Middle.*Last/u);
  });

  it("avoids any lookup for a plain document", async () => {
    const fetchBatch = vi.fn<Parameters<typeof loadReferences>[1]>();
    await expect(
      loadReferences(article(paragraph(text("Hello"))), fetchBatch)
    ).resolves.toEqual([]);
    expect(fetchBatch).not.toHaveBeenCalled();
  });

  it("bounds deep chains while retaining inline targets in the deepest block", async () => {
    const page = article(embed("1"));
    const fetchBatch = vi.fn<Parameters<typeof loadReferences>[1]>();
    for (let id = 1; id <= maxEmbedDepth; id += 1) {
      const child =
        id === maxEmbedDepth
          ? paragraph(ref("embedded-entry-inline", "guide"))
          : paragraph(text("Section"));
      fetchBatch.mockResolvedValueOnce(
        batch([
          block(
            String(id),
            paragraph(text(`Level ${id}`)),
            embed(String(id + 1)),
            child
          ),
        ])
      );
    }
    fetchBatch.mockResolvedValueOnce(batch([guide]));
    const refs = await loadReferences(page, fetchBatch);
    expect(fetchBatch).toHaveBeenLastCalledWith({
      assets: [],
      entries: ["guide"],
    });
    const html = renderToStaticMarkup(
      <PageRenderer
        locale="en-US"
        page={page}
        references={refs}
        localize={(path) => path}
      />
    );
    expect(html).toContain('<a href="/guide">Guide</a>');
    expect(html).toContain(`Level ${maxEmbedDepth}`);
    expect(html).not.toContain(`Level ${maxEmbedDepth + 1}`);
  });
});
