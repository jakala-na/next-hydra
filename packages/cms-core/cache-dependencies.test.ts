import { describe, expect, it } from "vitest";

import {
  collectContentTags,
  lookupTag,
  referenceChangeTags,
} from "./cache-dependencies";

function tags(data: unknown) {
  return collectContentTags("site", ["pages"], data, (node, add) => {
    if (node instanceof Object && "id" in node) {
      add({ id: String(node.id), kind: "entry" });
    }
  });
}

describe("published reference dependencies", () => {
  it("keeps distinct lookup paths in separate cache entries", () => {
    const paths = ["/", "/guide", "guide", "//guide", "/guide/"];
    expect(new Set(paths.map((path) => lookupTag("site", path))).size).toBe(
      paths.length
    );
  });

  it("visits separate projections of the same entity and stops at cycles", () => {
    const graph: unknown[] = [{ id: "a" }, { id: "a", link: { id: "b" } }];
    graph.push(graph);
    expect(tags(graph)).toEqual([
      "site",
      "pages",
      "site:entry:a",
      "site:entry:b",
    ]);
  });

  it("replaces dependencies on a fresh read and isolates entity kinds", () => {
    const first = tags({ child: { id: "a" }, id: "parent" });
    const next = tags({ child: { id: "b" }, id: "parent" });
    const changed = referenceChangeTags("site", "entry", "a");
    expect(changed.some((tag) => first?.includes(tag))).toBeTruthy();
    expect(changed.some((tag) => next?.includes(tag))).toBeFalsy();
    expect(
      referenceChangeTags("site", "asset", "a").some((tag) =>
        first?.includes(tag)
      )
    ).toBeFalsy();
  });

  it("rejects incomplete tag sets and widens an unaddressable change", () => {
    expect(
      tags(Array.from({ length: 127 }, (_, id) => ({ id })))
    ).toBeUndefined();
    expect(tags({ id: "bad,id" })).toBeUndefined();
    expect(referenceChangeTags("site", "entry", "bad,id")).toEqual(["site"]);
  });
});
