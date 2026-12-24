import "server-only";
import { withListKeys } from "@repo/design-system/lib/with-list-keys";
import type { Locale } from "@repo/i18n";
import { Fragment } from "react";
import type { ReactNode } from "react";

import type { ResultOf } from "../graphql";
import type {
  Block,
  Body,
  InlineReference,
  PageEntry,
  Reference,
} from "../lib/content";
import { bodyTargets, maxEmbedDepth } from "../lib/references";
import { entryLivePreview } from "../lib/utils/live-preview-helper";
import type { Inspector } from "../lib/utils/live-preview-helper";
import ComponentRenderer from "./component-renderer";
import { PreviewBody, PreviewComponents } from "./live-preview";
import { Article } from "./pages/article";
import type { ArticleFields } from "./pages/article";
import { indexReferences, richText } from "./rich-text";

type ArticlePage = ResultOf<typeof ArticleFields>;

interface Context {
  locale: Locale;
  localize: (href: string) => string;
  inspect?: Inspector;
  blocks: Map<string, Block>;
  links: ReturnType<typeof indexReferences>;
}

function createContext(
  references: Reference[],
  options: Pick<Context, "locale" | "localize" | "inspect">
): Context {
  const blocks = new Map<string, Block>();
  const links: InlineReference[] = [];
  for (const ref of references) {
    if (
      ref.__typename === "Asset" ||
      ref.__typename === "LandingPage" ||
      ref.__typename === "Article"
    ) {
      links.push(ref);
    } else {
      blocks.set(ref.sys.id, ref);
    }
  }
  return { ...options, blocks, links: indexReferences(links) };
}

function renderBody(
  owner: Block | ArticlePage,
  body: Body,
  context: Context,
  parents: string[],
  renderChild: (child: Block, parents: string[]) => ReactNode
): ReactNode {
  const ancestors = [...parents, owner.sys.id];
  function embed(id: string) {
    const child = context.blocks.get(id);
    if (!child || parents.length >= maxEmbedDepth || ancestors.includes(id)) {
      return null;
    }
    return <div className="not-prose">{renderChild(child, ancestors)}</div>;
  }
  if (!context.inspect) {
    return richText(body, context, embed);
  }
  // Only resolved React slots cross the preview boundary. A nested component
  // can safely import server-only clients and await its own data.
  const embeds = new Map<string, ReactNode>();
  const references = new Set<InlineReference>();
  for (const { id, linkType } of bodyTargets(body, parents.length)) {
    const linked =
      linkType === "Asset"
        ? context.links.assets.get(id)
        : context.links.entries.get(id);
    if (linked) {
      references.add(linked);
    } else if (linkType === "Entry" && !embeds.has(id)) {
      embeds.set(id, embed(id));
    }
  }
  return (
    <PreviewBody
      data={{ __typename: owner.__typename, body, sys: owner.sys }}
      locale={context.locale}
      references={[...references]}
      embeds={embeds}
    />
  );
}

export function PageRenderer({
  page,
  references,
  locale,
  localize,
  inspect,
}: {
  page: PageEntry;
  references: Reference[];
  locale: Locale;
  localize: (href: string) => string;
  inspect?: Inspector;
}) {
  const context = createContext(references, { inspect, locale, localize });
  function renderEntry(data: Block | ArticlePage, parents: string[]) {
    const props = {
      livePreviewHelper: entryLivePreview(data.sys.id, inspect),
      locale,
      localize,
      renderRichText: (body: Body): ReactNode =>
        renderBody(data, body, context, parents, renderEntry),
    };
    return data.__typename === "Article" ? (
      <Article {...props} data={data} />
    ) : (
      <ComponentRenderer {...props} data={data} />
    );
  }
  if (page.__typename === "Article") {
    return renderEntry(page, []);
  }
  // A shared space can return just __typename for blocks outside this composition.
  const blocks =
    page.componentsCollection?.items.filter(
      (item) => item !== null && "sys" in item
    ) ?? [];
  if (inspect) {
    const components = new Map(
      blocks.map((block) => [block.sys.id, renderEntry(block, [])])
    );
    const items = blocks.map(({ __typename, sys }) => ({ __typename, sys }));
    return (
      <div {...inspect(page.sys.id, "components")}>
        <PreviewComponents
          data={{
            __typename: page.__typename,
            componentsCollection: { items },
            sys: page.sys,
          }}
          locale={locale}
          components={components}
        />
      </div>
    );
  }
  return withListKeys(blocks, (data) => data.sys.id).map(({ item, key }) => (
    <Fragment key={key}>{renderEntry(item, [])}</Fragment>
  ));
}
