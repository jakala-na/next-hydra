import type { JsonValue } from "@drupal-canvas/headless";
import { z } from "zod/v4";

import type { JsonRenderSpec } from "./canvas-page-template";

type MockElement = {
  props?: Record<string, JsonValue>;
  slots?: Record<string, string[]>;
  type: string;
};

/** One entry of a component's Workbench `mocks.json`. */
export type ComponentMock = {
  elements?: Record<string, MockElement>;
  name: string;
  props?: Record<string, JsonValue>;
  root?: string;
  slots?: Record<string, string[]>;
};

/** Example props by component machine name, from `component.yml`. */
export type ExampleProps = (machineName: string) => Record<string, JsonValue>;

/**
 * A container that holds the previewed component in some mock. The preview
 * renders the component in it, so the component shows on the background it
 * is designed for.
 */
export type PreviewContainer = {
  props?: Record<string, JsonValue>;
  slot: string;
  type: string;
};

/** Registry key of the element that holds the previewed component's tree. */
export const PREVIEW_OUTLET = "component-preview-outlet";

const UUID_PREFIX = "component-preview";

function machineName(type: string): string {
  return type.replace(/^js\./u, "");
}

/**
 * Builds a draft component tree from a Workbench mock, so that a Library
 * thumbnail shows a container with the components that belong in it.
 *
 * Every element starts from its component's example props, and the mock's
 * props override them. Each element key is a stable instance UUID, which the
 * editor needs to measure and crop the thumbnail.
 */
export function buildMockPreviewTree(
  componentName: string,
  mock: ComponentMock,
  exampleProps: ExampleProps
): JsonRenderSpec {
  const mockElements = mock.elements ?? {};
  const elements: JsonRenderSpec["elements"] = {};
  const visiting = new Set<string>();

  const addElement = (key: string, element: MockElement): string => {
    const uuid = `${UUID_PREFIX}-${key}`;
    const name = machineName(element.type);
    const slots = Object.fromEntries(
      Object.entries(element.slots ?? {}).map(([slot, keys]) => [
        slot,
        keys.flatMap((childKey) => {
          const child = mockElements[childKey];
          // Mocks are authored by hand; skip unknown or circular references.
          if (!child || visiting.has(childKey)) {
            return [];
          }
          visiting.add(childKey);
          const childUuid = addElement(childKey, child);
          visiting.delete(childKey);
          return [childUuid];
        }),
      ])
    );
    elements[uuid] = {
      children: [],
      props: { ...exampleProps(name), ...element.props },
      slots,
      type: `js.${name}`,
    };
    return uuid;
  };

  const rootElement: MockElement = (mock.root
    ? mockElements[mock.root]
    : undefined) ?? {
    props: mock.props,
    slots: mock.slots,
    type: `js.${componentName}`,
  };
  visiting.add(mock.root ?? "root");
  const root = addElement(mock.root ?? "root", rootElement);
  return { elements, root };
}

/**
 * Builds the container a previewed component shows in. It renders outside
 * editor mode, so the editor crops the thumbnail to the component while the
 * container's background shows behind it. Its slot holds the
 * {@link PREVIEW_OUTLET} element, which renders the component's own tree.
 */
export function buildPreviewContainerTree(
  container: PreviewContainer,
  exampleProps: ExampleProps
): JsonRenderSpec {
  const name = machineName(container.type);
  return {
    elements: {
      container: {
        children: [],
        props: { ...exampleProps(name), ...container.props },
        slots: { [container.slot]: [PREVIEW_OUTLET] },
        type: container.type,
      },
      [PREVIEW_OUTLET]: {
        children: [],
        props: {},
        type: `js.${PREVIEW_OUTLET}`,
      },
    },
    root: "container",
  };
}

/**
 * Finds a mock of another component that places `componentName` in a slot.
 */
export function findPreviewContainer(
  componentName: string,
  mocks: Iterable<[string, ComponentMock]>
): PreviewContainer | undefined {
  for (const [containerName, mock] of mocks) {
    if (containerName === componentName || mock.root) {
      continue;
    }
    for (const [slot, keys] of Object.entries(mock.slots ?? {})) {
      if (
        keys.some(
          (key) =>
            machineName(mock.elements?.[key]?.type ?? "") === componentName
        )
      ) {
        return { props: mock.props, slot, type: `js.${containerName}` };
      }
    }
  }
}

const propExamples = z.object({ examples: z.array(z.json()).min(1) });

/** The first example of each prop in a component manifest entry. */
export function firstExamples(
  props: Record<string, JsonValue | undefined>
): ReturnType<ExampleProps> {
  const result: Record<string, JsonValue> = {};
  for (const [key, definition] of Object.entries(props)) {
    const parsed = propExamples.safeParse(definition);
    const example = parsed.data?.examples[0];
    if (example !== undefined) {
      result[key] = example;
    }
  }
  return result;
}
