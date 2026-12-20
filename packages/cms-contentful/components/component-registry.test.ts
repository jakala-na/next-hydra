import { stringifyDocument } from "@urql/core";
import { describe, expect, it } from "vitest";

import { pageQuery, referencesQuery } from "../lib/page-query";
import { componentMap } from "./component-renderer";

describe("Contentful component registry", () => {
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
