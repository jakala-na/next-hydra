import { readFile, readdir } from "node:fs/promises";

import { locales } from "@repo/i18n/config";
import { describe, expect, it } from "vitest";
import { z } from "zod";

describe("installed profile database coverage", () => {
  it("covers installed locales and cloud uploads in the shipped native baseline", async () => {
    const directory = new URL("../migrations/", import.meta.url);
    const files = await readdir(directory);
    const snapshots = files.filter((file) => file.endsWith(".json"));
    // oxlint-disable-next-line unicorn/no-array-sort -- This new array targets ES2022.
    const filename = z.string().parse(snapshots.sort().at(-1));
    const snapshot = z
      .object({
        enums: z.record(z.object({ values: z.array(z.string()) })),
        tables: z.record(z.unknown()),
      })
      .parse(JSON.parse(await readFile(new URL(filename, directory), "utf-8")));
    for (const name of [
      "public._locales",
      "public.enum__pages_v_published_locale",
      "public.enum__site_settings_v_published_locale",
    ]) {
      expect(snapshot.enums[name]?.values).toEqual(
        expect.arrayContaining([...locales])
      );
    }
    expect(Object.keys(snapshot.tables)).toContain(
      "public.payload_upload_sessions"
    );
  });
});
