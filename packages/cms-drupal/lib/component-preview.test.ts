import {
  cpSync,
  existsSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { JsonValue } from "@drupal-canvas/headless";
import { describe, expect, it, vi } from "vitest";

import { getPreviewComponents } from "./component-manifest";
import {
  buildMockPreviewTree,
  buildPreviewContainerTree,
  findPreviewContainer,
  firstExamples,
  PREVIEW_OUTLET,
} from "./component-preview";
import type { ComponentMock } from "./component-preview";

const examples = new Map<string, Record<string, JsonValue>>([
  ["card-collection", { heading: "Explore more", layout: "grid" }],
  ["story-card", { title: "Example story" }],
]);
const exampleProps = (name: string) => examples.get(name) ?? {};

describe("component previews from Workbench mocks", () => {
  it("keys slot elements by UUID and fills props from examples", () => {
    const tree = buildMockPreviewTree(
      "card-collection",
      {
        elements: {
          first: { props: { title: "First" }, type: "js.story-card" },
          second: { type: "js.story-card" },
        },
        name: "Grid",
        props: { heading: "Discover" },
        slots: { cards: ["first", "missing", "second"] },
      },
      exampleProps
    );

    expect(tree.root).toBe("component-preview-root");
    expect(tree.elements).toEqual({
      "component-preview-first": {
        children: [],
        props: { title: "First" },
        slots: {},
        type: "js.story-card",
      },
      "component-preview-root": {
        children: [],
        props: { heading: "Discover", layout: "grid" },
        slots: {
          cards: ["component-preview-first", "component-preview-second"],
        },
        type: "js.card-collection",
      },
      "component-preview-second": {
        children: [],
        props: { title: "Example story" },
        slots: {},
        type: "js.story-card",
      },
    });
  });

  it("starts from the named root of an advanced mock", () => {
    const tree = buildMockPreviewTree(
      "story-card",
      {
        elements: { card: { props: { title: "Root" }, type: "js.story-card" } },
        name: "Advanced",
        root: "card",
      },
      exampleProps
    );
    expect(tree.root).toBe("component-preview-card");
    expect(tree.elements[tree.root]?.props).toEqual({ title: "Root" });
  });

  it("takes each prop's first example", () => {
    expect(
      firstExamples({
        color: { examples: ["white", "red"] },
        unit: {},
        value: { examples: ["520+"] },
      })
    ).toEqual({ color: "white", value: "520+" });
  });

  it("places an item's tree in its container through an outlet", () => {
    const mocks: [string, ComponentMock][] = [
      ["story-card", { name: "Card", props: { title: "Own" } }],
      [
        "card-collection",
        {
          elements: { card: { type: "js.story-card" } },
          name: "Grid",
          props: { heading: "Discover" },
          slots: { cards: ["card"] },
        },
      ],
    ];
    const container = findPreviewContainer("story-card", mocks);
    expect(container).toEqual({
      props: { heading: "Discover" },
      slot: "cards",
      type: "js.card-collection",
    });
    if (!container) {
      return;
    }

    const tree = buildPreviewContainerTree(container, exampleProps);
    expect(tree.elements[tree.root]).toEqual({
      children: [],
      props: { heading: "Discover", layout: "grid" },
      slots: { cards: [PREVIEW_OUTLET] },
      type: "js.card-collection",
    });
    expect(tree.elements[PREVIEW_OUTLET]?.type).toBe(`js.${PREVIEW_OUTLET}`);
    expect(findPreviewContainer("card-collection", mocks)).toBeUndefined();
  });
});

describe("Canvas thumbnail metadata", () => {
  it("reflects component edits in development before any build", async ({
    onTestFinished,
  }) => {
    const root = mkdtempSync(path.join(tmpdir(), "canvas-preview-"));
    onTestFinished(() => {
      vi.unstubAllEnvs();
      rmSync(root, { force: true, recursive: true });
    });
    const source = path.resolve(import.meta.dirname, "..");
    const component = "canvas-components/text";
    cpSync(
      path.join(source, "canvas.config.json"),
      path.join(root, "canvas.config.json")
    );
    cpSync(path.join(source, component), path.join(root, component), {
      recursive: true,
    });
    vi.stubEnv("CANVAS_PROJECT_ROOT", root);
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("CANVAS_COMPONENT_MANIFEST_JSON", undefined);
    const initial = await getPreviewComponents();
    expect(initial.get("text")?.required).toEqual(["text"]);
    writeFileSync(
      path.join(root, component, "component.yml"),
      "name: Text\nmachineName: text\nstatus: true\nrequired: []\nprops: { properties: {} }\nslots: {}\n"
    );
    const updated = await getPreviewComponents();
    expect(updated.get("text")?.required).toEqual([]);
    expect(
      existsSync(path.join(root, ".canvas/components.manifest.json"))
    ).toBeFalsy();
  });

  it("uses the deployed manifest in production", async ({ onTestFinished }) => {
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv(
      "CANVAS_COMPONENT_MANIFEST_JSON",
      JSON.stringify({
        components: [{ machineName: "deployed", props: {}, required: [] }],
      })
    );
    const deployed = await getPreviewComponents();
    expect([...deployed.keys()]).toEqual(["deployed"]);
  });
});
