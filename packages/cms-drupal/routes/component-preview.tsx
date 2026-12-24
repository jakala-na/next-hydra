import {
  CANVAS_COMPONENT_PREVIEW_QUERY,
  CANVAS_PATTERN_PREVIEW_QUERY,
} from "@drupal-canvas/headless";
import type {
  CanvasComponentTree as CanvasContent,
  JsonValue,
} from "@drupal-canvas/headless";
import { getDraftData } from "@drupal-canvas/headless-next";
import { isPageRedirect } from "@drupal-canvas/headless/server";

import { CanvasComponentTree } from "../components/canvas-component-tree";
import { canvasServer } from "../lib/canvas-server";
import { getPreviewComponents } from "../lib/component-manifest";
import {
  buildMockPreviewTree,
  buildPreviewContainerTree,
  findPreviewContainer,
  firstExamples,
  PREVIEW_OUTLET,
} from "../lib/component-preview";
import type { ComponentMock } from "../lib/component-preview";

/** The component's first Workbench mock, if it has one. */
async function loadMock(machineName: string): Promise<ComponentMock | null> {
  try {
    // SAFETY: every `mocks.json` follows the Workbench format.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- See SAFETY.
    const file = (await import(
      `../canvas-components/${machineName}/mocks.json`
    )) as { default: { mocks?: ComponentMock[] } };
    return file.default.mocks?.[0] ?? null;
  } catch {
    return null;
  }
}

async function loadAllMocks(
  names: Iterable<string>
): Promise<[string, ComponentMock][]> {
  const mocks = await Promise.all(
    [...names].map(async (name) => [name, await loadMock(name)] as const)
  );
  return mocks.flatMap(([name, mock]) => (mock ? [[name, mock]] : []));
}

type PreviewTree = {
  /** Renders around the tree outside editor mode, so cropping ignores it. */
  container?: CanvasContent;
  tree: CanvasContent;
};

async function getPreviewTree(
  componentId: string
): Promise<PreviewTree | null> {
  const manifestComponents = await getPreviewComponents();
  /**
   * Examples for required props only, as Workbench fills them, so a mock keeps
   * the optional props its real content leaves empty.
   */
  function exampleProps(machineName: string): Record<string, JsonValue> {
    const component = manifestComponents.get(machineName);
    if (!component) {
      return {};
    }
    const required = new Set<string>(component.required);
    return Object.fromEntries(
      Object.entries(firstExamples(component.props)).filter(([name]) =>
        required.has(name)
      )
    );
  }

  const machineName = componentId.replace(/^js\./u, "");
  if (
    /^[a-z0-9-]+$/u.test(machineName) &&
    manifestComponents.has(machineName)
  ) {
    const mock = await loadMock(machineName);
    if (mock) {
      const container = findPreviewContainer(
        machineName,
        await loadAllMocks(manifestComponents.keys())
      );
      return {
        container: container
          ? buildPreviewContainerTree(container, exampleProps)
          : undefined,
        tree: buildMockPreviewTree(machineName, mock, exampleProps),
      };
    }
  }
  const page = await canvasServer.fetchComponentPreview(componentId);
  return page && !isPageRedirect(page) && page.content
    ? { tree: page.content }
    : null;
}

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** A saved pattern's component tree, rendered by Drupal. */
async function getPatternPreviewTree(
  patternId: string
): Promise<PreviewTree | null> {
  const page = await canvasServer.fetchPatternPreview(patternId);
  return page && !isPageRedirect(page) && page.content
    ? { tree: page.content }
    : null;
}

/**
 * Canvas Library thumbnail for one component or pattern, inside the site's
 * page styles. A component with a Workbench mock shows that composition, such
 * as a Card Collection with its cards; other components show Drupal's
 * default-value preview, and a pattern shows its saved components. The editor
 * requests it from the current draft session.
 */
export default async function ComponentPreviewPage({ searchParams }: Props) {
  const query = await searchParams;
  const [componentId] = [query[CANVAS_COMPONENT_PREVIEW_QUERY]].flat();
  const [patternId] = [query[CANVAS_PATTERN_PREVIEW_QUERY]].flat();
  if (!(await getDraftData())) {
    return null;
  }
  let preview: PreviewTree | null = null;
  if (componentId !== undefined) {
    preview = await getPreviewTree(componentId);
  } else if (patternId !== undefined) {
    preview = await getPatternPreviewTree(patternId);
  }
  if (!preview) {
    return null;
  }
  const tree = <CanvasComponentTree tree={preview.tree} preview />;
  return (
    <main data-canvas-component-preview-document="">
      {preview.container ? (
        <CanvasComponentTree
          tree={preview.container}
          components={{ [PREVIEW_OUTLET]: () => tree }}
        />
      ) : (
        tree
      )}
    </main>
  );
}
