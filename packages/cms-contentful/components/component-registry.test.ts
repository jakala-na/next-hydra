import { stringifyDocument } from "@urql/core";
import { describe, expect, it } from "vitest";

import { pageQuery, referencesQuery } from "../lib/page-query";
import { componentFragments, componentMap } from "./component-registry";

describe("Contentful component registry", () => {
  it("lists each adapter's fragment in registry order", () => {
    expect(componentFragments).toEqual(
      Object.values(componentMap).map((adapter) => adapter.fragment)
    );
  });

  it("includes each registered fragment in both page and embed lookups", () => {
    for (const [type, adapter] of Object.entries(componentMap)) {
      const [definition] = adapter.fragment.definitions;
      if (!definition || !("typeCondition" in definition)) {
        throw new Error(`Expected a fragment for ${type}`);
      }
      expect(definition.typeCondition.name.value).toBe(type);
      for (const query of [pageQuery, referencesQuery]) {
        const document = stringifyDocument(query);
        expect(document).toContain(`...${definition.name.value}`);
        expect(document).toContain(stringifyDocument(adapter.fragment));
      }
    }
  });
});
