import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { ResultOf } from "../../graphql";
import {
  entryLivePreview,
  inspectorFor,
} from "../../lib/utils/live-preview-helper";
import type { FeaturedArticlesBlock } from "./featured-articles-fragment";
import { FeaturedArticlesView } from "./featured-articles-view";

const data: ResultOf<typeof FeaturedArticlesBlock> = {
  __typename: "FeaturedArticles",
  articlesCollection: {
    items: [
      null,
      {
        __typename: "Article",
        image: null,
        path: "/guide",
        summary: "Repair tips",
        sys: { id: "article", publishedAt: "2026-08-03T12:00:00Z" },
        title: "Maintenance",
      },
    ],
  },
  body: null,
  sys: { id: "guides" },
  title: "Selected articles",
};

describe("Contentful featured articles", () => {
  it.each([true, false])(
    "renders linked articles with preview %s",
    (preview) => {
      const inspect = preview ? inspectorFor("en-US") : undefined;
      const helper = entryLivePreview(data.sys.id, inspect);
      const html = renderToStaticMarkup(
        <FeaturedArticlesView
          data={data}
          locale="en-US"
          readMoreLabel="Read guide"
          inspect={inspect}
          localize={(path) => path}
          livePreviewProps={helper?.getUIProps({
            articles: "articles",
            description: "body",
            title: "title",
          })}
        >
          <p>From our team</p>
        </FeaturedArticlesView>
      );
      expect(html).toContain("August 3, 2026");
      expect(html).toContain('href="/guide"');
      expect(html).toContain("Read guide");
      expect(html.includes('data-contentful-field-id="articles"')).toBe(
        preview
      );
      expect(
        html.includes(
          'data-contentful-field-id="summary" data-contentful-entry-id="article"'
        )
      ).toBe(preview);
    }
  );
});
