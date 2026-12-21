import { isCanvasComponentTreeSlotEmpty } from "@drupal-canvas/headless";
import type {
  CanvasComponentTree,
  CanvasComponentTreeElement,
} from "@drupal-canvas/headless";

/** The flat json-render document Canvas returns, as opposed to legacy Custom Elements. */
export type JsonRenderSpec = Extract<
  CanvasComponentTree,
  { elements: unknown }
>;

const SHELL_TYPE = "js.site-shell";
const APPLICATION_CONTENT_KEY = "application-content";
const PAGE_CONTENT_KEY = "page-content";

/** Narrow content to the json-render documents this Canvas version returns. */
function asSpec(tree: CanvasComponentTree | null): JsonRenderSpec | null {
  return tree && "elements" in tree ? tree : null;
}

/** Find the native template shell without depending on Drupal's structural wrappers. */
export function findPageShell(
  tree: CanvasComponentTree | null
): CanvasComponentTreeElement | undefined {
  return Object.values(asSpec(tree)?.elements ?? {}).find(
    (element) => element.type === SHELL_TYPE
  );
}

/** Substitute the Next.js route outlet for the shell's routed content. */
export function withApplicationContent(tree: JsonRenderSpec): JsonRenderSpec {
  const elements = Object.fromEntries(
    Object.entries(tree.elements).map(([key, element]) => [
      key,
      element.type === SHELL_TYPE
        ? {
            ...element,
            slots: { ...element.slots, content: [APPLICATION_CONTENT_KEY] },
          }
        : element,
    ])
  );
  elements[APPLICATION_CONTENT_KEY] = {
    children: [],
    props: {},
    type: `js.${APPLICATION_CONTENT_KEY}`,
  };
  return { ...tree, elements };
}

/**
 * Empty every slot that holds only default markup.
 *
 * Drupal's draft responses fill empty slots with Canvas's drop-zone
 * placeholder markup. The editor-mode renderer replaces it with its own, but
 * shared template chrome renders outside editor mode while a page is edited,
 * where the placeholders would take up space around the header and footer.
 */
export function withoutEmptySlotMarkup(tree: JsonRenderSpec): JsonRenderSpec {
  return {
    ...tree,
    elements: Object.fromEntries(
      Object.entries(tree.elements).map(([key, element]) => [
        key,
        element.slots
          ? {
              ...element,
              slots: Object.fromEntries(
                Object.entries(element.slots).map(([name, slot]) => [
                  name,
                  isCanvasComponentTreeSlotEmpty(tree, slot) ? [] : slot,
                ])
              ),
            }
          : element,
      ])
    ),
  };
}

/** Extract routed content, retaining component IDs and draft boundaries. */
export function getPageContent(
  tree: CanvasComponentTree | null
): CanvasComponentTree | null {
  const spec = asSpec(tree);
  const shell = findPageShell(spec);
  if (!(spec && shell)) {
    return tree;
  }
  return {
    ...spec,
    elements: {
      ...spec.elements,
      [PAGE_CONTENT_KEY]: {
        type: "renderless-container",
        props: {},
        children: shell.slots?.content ?? [],
      },
    },
    root: PAGE_CONTENT_KEY,
  };
}
