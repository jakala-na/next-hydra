import { describe, expect, it } from "vitest";

import type { JsonRenderSpec } from "./canvas-page-template";
import {
  findPageShell,
  getPageContent,
  withApplicationContent,
} from "./canvas-page-template";

const shellElement = {
  type: "js.site-shell",
  props: { headerAndFooter: "full" },
  children: [],
  slots: {
    content: ["hero"],
    postFooter: ["footer-text"],
    preHeader: ["announcement"],
  },
};

const page: JsonRenderSpec = {
  root: "wrapper",
  elements: {
    wrapper: { type: "renderless-container", props: {}, children: ["shell"] },
    shell: shellElement,
    hero: { type: "js.hero", props: { title: "CMS page" }, children: [] },
    "footer-text": {
      type: "js.text",
      props: { text: "Shared footer" },
      children: [],
    },
    announcement: {
      type: "js.text",
      props: { text: "Shared announcement" },
      children: [],
    },
  },
};

describe("native Canvas page templates", () => {
  it("finds the shell through nested structural groups", () => {
    expect(findPageShell(page)).toBe(shellElement);
    expect(findPageShell(null)).toBeUndefined();
  });

  it("keeps global content and component identities when inserting an application route", () => {
    const result = withApplicationContent(page);
    const shell = findPageShell(result);
    expect(shell?.props).toEqual(shellElement.props);
    expect(shell?.slots?.preHeader).toEqual(["announcement"]);
    expect(shell?.slots?.postFooter).toEqual(["footer-text"]);
    expect(shell?.slots?.content).toEqual(["application-content"]);
    expect(result.elements["application-content"]?.type).toBe(
      "js.application-content"
    );
    expect(shellElement.slots?.content).toEqual(["hero"]);
  });

  it("keeps routed content separate from shared chrome", () => {
    const result = getPageContent(page);
    expect(result && "elements" in result).toBe(true);
    if (!(result && "elements" in result)) {
      return;
    }
    expect(result.elements[result.root]).toEqual({
      type: "renderless-container",
      props: {},
      children: ["hero"],
    });
  });
});
