import { describe, expect, it } from "vitest";

import type { JsonRenderSpec } from "./canvas-page-template";
import {
  findPageShell,
  getPageContent,
  withApplicationContent,
  withoutEmptySlotMarkup,
} from "./canvas-page-template";

const shellElement = {
  children: [],
  props: { canvasUuid: "shell-uuid" },
  slots: {
    content: ["hero"],
    postFooter: ["footer-text"],
    preHeader: ["announcement"],
  },
  type: "js.site-shell",
};

const page: JsonRenderSpec = {
  elements: {
    announcement: {
      children: [],
      props: { text: "Shared announcement" },
      type: "js.text",
    },
    "footer-text": {
      children: [],
      props: { text: "Shared footer" },
      type: "js.text",
    },
    hero: { children: [], props: { title: "CMS page" }, type: "js.hero" },
    shell: shellElement,
    wrapper: { children: ["shell"], props: {}, type: "renderless-container" },
  },
  root: "wrapper",
};

describe("native Canvas page templates", () => {
  it("finds the shell through nested structural groups", () => {
    expect(findPageShell(page)).toBe(shellElement);
    expect(findPageShell(null)).toBeUndefined();
  });

  it("keeps global content and component identities when inserting an application route", () => {
    const result = withApplicationContent(page);
    const shell = findPageShell(result);
    expect(shell).toMatchObject({
      props: shellElement.props,
      slots: {
        content: ["application-content"],
        postFooter: ["footer-text"],
        preHeader: ["announcement"],
      },
    });
    expect(result.elements["application-content"]?.type).toBe(
      "js.application-content"
    );
    expect(shellElement.slots?.content).toEqual(["hero"]);
  });

  it("keeps routed content separate from shared chrome", () => {
    const result = getPageContent(page);
    expect(result && "elements" in result).toBeTruthy();
    if (!(result && "elements" in result)) {
      return;
    }
    expect(result.elements[result.root]).toEqual({
      children: ["hero"],
      props: {},
      type: "renderless-container",
    });
  });

  it("empties draft placeholder markup in shared chrome but keeps placed components", () => {
    const placeholder = '<div class="canvas--slot-empty-placeholder"></div>';
    const result = withoutEmptySlotMarkup({
      ...page,
      elements: {
        ...page.elements,
        placeholder: {
          children: [],
          props: { markup: placeholder },
          type: "drupal-markup",
        },
        shell: {
          ...shellElement,
          slots: {
            ...shellElement.slots,
            postHeader: ["placeholder"],
          },
        },
      },
    });
    const shell = findPageShell(result);
    expect(shell?.slots?.postHeader).toEqual([]);
    expect(shell?.slots?.preHeader).toEqual(["announcement"]);
    expect(shell?.props).toEqual(shellElement.props);
  });
});
