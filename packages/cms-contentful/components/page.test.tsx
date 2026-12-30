import { NextIntlClientProvider } from "@repo/i18n";
import { getMessageCatalog } from "@repo/i18n/catalog";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ResultOf } from "../graphql";
import { resolveEntry } from "../lib/content";
import type { ArticlePage, LandingPage } from "../lib/content";
import { fetchGraphql } from "../lib/graphql";
import { announcementProps, navigationProps } from "../lib/layout-query";
import type { announcementQuery } from "../lib/layout-query";
import { pageQuery } from "../lib/page-query";
import { inspectorFor } from "../lib/utils/live-preview-helper";
import { PageRenderer } from "./page-renderer";

const articlePath = "/resources/preventive-maintenance-checklist";
const article: ArticlePage = {
  __typename: "Article",
  body: {
    json: {
      content: [
        {
          content: [
            {
              data: {},
              marks: [{ type: "bold" }],
              nodeType: "text",
              value: "Inspect the equipment.",
            },
          ],
          data: {},
          nodeType: "paragraph",
        },
      ],
      data: {},
      nodeType: "document",
    },
  },
  image: null,
  path: articlePath,
  summary: null,
  sys: { id: "article" },
  title: "Maintenance",
};
const home: LandingPage = {
  __typename: "LandingPage",
  componentsCollection: {
    items: [
      null,
      {
        __typename: "Hero",
        actionsCollection: {
          items: [
            {
              __typename: "CallToAction",
              externalUrl: "https://fallback.example",
              internalContent: {
                __typename: "Article",
                path: articlePath,
                sys: { id: "article" },
              },
              label: "Guide",
              sys: { id: "action" },
            },
          ],
        },
        body: null,
        image: null,
        sys: { id: "hero" },
        tagline: null,
        title: "Equipment",
      },
    ],
  },
  path: "/",
  sys: { id: "home" },
  title: "Home",
};

const inspectField = inspectorFor("en-US");
function render(
  pages: (typeof home)[],
  articles: (typeof article)[],
  inspect?: (entry: string, field: string) => Record<string, string>
) {
  const page = resolveEntry({
    articleCollection: { items: articles },
    landingPageCollection: { items: pages },
  });
  return page
    ? renderToStaticMarkup(
        <NextIntlClientProvider
          locale="en-US"
          messages={getMessageCatalog("en-US")}
          timeZone="UTC"
        >
          <PageRenderer
            locale="en-US"
            references={[]}
            inspect={inspect}
            page={page}
            localize={(href) => href}
          />
        </NextIntlClientProvider>
      )
    : undefined;
}
const pageData = {
  articleCollection: { items: [] },
  landingPageCollection: { items: [home] },
};
async function loadPage(payload: typeof pageData | null, ...codes: string[]) {
  vi.stubGlobal("fetch", () =>
    Response.json({
      data: payload,
      errors: codes.map((code) => ({
        extensions: { contentful: { code } },
        message: code,
        path: [
          "landingPageCollection",
          "items",
          0,
          "componentsCollection",
          "items",
          0,
        ],
      })),
    })
  );
  return await fetchGraphql(
    { environment: "master", space: "test", token: "delivery" },
    pageQuery,
    { locale: "en-US", path: "/", preview: false },
    false
  );
}

describe("Contentful GraphQL responses", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("renders the remaining blocks when a linked entry is unavailable", async () => {
    const page = resolveEntry(await loadPage(pageData, "UNRESOLVABLE_LINK"));
    expect.assert(page?.__typename === "LandingPage");
    expect(render([page], [])).toContain("Equipment");
  });

  it("rejects missing data and unrelated errors even with a broken link", async () => {
    await expect(loadPage(null, "UNRESOLVABLE_LINK")).rejects.toThrow(
      "editorial query"
    );
    await expect(
      loadPage(pageData, "UNRESOLVABLE_LINK", "ACCESS_TOKEN_INVALID")
    ).rejects.toThrow("editorial query");
  });
});

describe("Published Contentful pages", () => {
  it("renders a linked hero without an image and skips absent blocks", () => {
    const html = render([home], []);
    expect(html).toContain("Equipment");
    expect(html).toContain(articlePath);
  });

  it("renders the article body with its marks", () => {
    expect(render([], [article])).toContain(
      "<strong>Inspect the equipment.</strong>"
    );
  });

  it("tags fields with their owning entry only when an inspector is provided", () => {
    const html = render([], [article], inspectField);
    expect(render([home], [], inspectField)).toContain(
      'data-contentful-field-id="title" data-contentful-entry-id="hero"'
    );
    expect(html).toContain(
      'data-contentful-field-id="summary" data-contentful-entry-id="article"'
    );
    expect(html).toContain(
      'data-contentful-field-id="body" data-contentful-entry-id="article"'
    );
    expect(render([home], [])).not.toContain("data-contentful-");
  });

  it("tags the landing page collection and maps design-system props to the CMS fields", () => {
    const html = render([home], [], inspectField);
    expect(html).toContain(
      'data-contentful-field-id="components" data-contentful-entry-id="home"'
    );
    expect(html).toContain(
      'data-contentful-field-id="actions" data-contentful-entry-id="hero"'
    );
    expect(html).toContain(
      'data-contentful-field-id="label" data-contentful-entry-id="action"'
    );
    expect(html).toContain('data-contentful-locale="en-US"');
  });

  it("reports conflicting routes", () => {
    expect(() => render([home], [{ ...article, path: "/" }])).toThrow(
      "share a route"
    );
  });

  it("returns no page for a missing route", () => {
    expect(render([], [])).toBeUndefined();
  });
});

describe("Contentful announcements", () => {
  const action = {
    __typename: "CallToAction" as const,
    externalUrl: "/news",
    internalContent: null,
    label: "Read more",
    sys: { id: "news" },
  };
  const menuItem = { href: "/news", title: "Read more" };
  const navigation = {
    brandName: "Example",
    footer: null,
    footerDescription: null,
    menu: { items: [menuItem] },
    sys: { id: "nav" },
  };
  type Announcement = NonNullable<
    ResultOf<typeof announcementQuery>["announcementCollection"]
  >["items"][number];
  const layout = (item: Omit<NonNullable<Announcement>, "sys"> | null) => ({
    ...navigationProps({ navigationCollection: { items: [navigation] } }),
    announcement: announcementProps({
      announcementCollection: {
        items: [item && { ...item, sys: { id: "notice" } }],
      },
    }),
  });

  it.each([
    null,
    { action, message: null },
    { action, message: " " },
    { action: null, message: "News" },
    { action: { ...action, externalUrl: null }, message: "News" },
    { action: { ...action, label: "" }, message: "News" },
    { action: { ...action, externalUrl: "//example.org" }, message: "News" },
  ])(
    "skips an incomplete announcement and preserves navigation (%#)",
    (entry) => {
      const data = layout(entry);
      expect(data.announcement).toBeUndefined();
      expect(data.navigationItems).toEqual(navigation.menu.items);
    }
  );

  it("shows a complete message and action", () => {
    const data = layout({ action, message: " News " });
    expect(data.announcement).toEqual({ link: menuItem, message: "News" });
  });
});
