import type {
  CanvasComponentTree as CanvasContent,
  CanvasContext,
} from "@drupal-canvas/headless";
import { CanvasComponentTree as ServerCanvasComponentTree } from "@drupal-canvas/headless-react/server";
import type { CanvasComponentRegistry } from "@drupal-canvas/headless-react/server";

import generatedCanvasComponents from "../.canvas/components";
import CanvasArticleCardNextAdapter from "../canvas-components/article-card/next";
import CanvasArticleNextAdapter from "../canvas-components/article/next";

const canvasComponents = {
  ...generatedCanvasComponents,
  article: CanvasArticleNextAdapter,
  "article-card": CanvasArticleCardNextAdapter,
} satisfies CanvasComponentRegistry;

type CanvasComponentTreeProps = {
  components?: CanvasComponentRegistry;
  /** The routed page's context, for `usePageContext()` and `useSiteContext()`. */
  context?: CanvasContext;
  /** Whether Canvas editor boundaries and empty drop areas render. */
  preview?: boolean;
  tree: CanvasContent | null;
};

/**
 * Resolves the generated Canvas registry in the Server Component graph.
 * Individual registry entries can still opt into a client boundary; only the
 * SDK's page-context and JSON:API providers are client components.
 */
export const CanvasComponentTree = ({
  components,
  context,
  preview = false,
  tree,
}: CanvasComponentTreeProps) => (
  <ServerCanvasComponentTree
    components={{ ...canvasComponents, ...components }}
    context={context}
    preview={preview}
    tree={tree}
  />
);
