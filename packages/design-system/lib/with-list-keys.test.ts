import { describe, expect, it } from "vitest";

import { withListKeys } from "./with-list-keys";

const keys = (types: string[]) =>
  withListKeys(types, (type) => type).map(({ key }) => key);

describe(withListKeys, () => {
  it("keeps repeated entries distinct when another kind of row is inserted", () => {
    const before = keys(["hero", "text", "text"]);
    const after = keys(["hero", "products", "text", "text"]);

    expect(new Set(before).size).toBe(3);
    expect(after.slice(2)).toEqual(before.slice(1));
  });
});
