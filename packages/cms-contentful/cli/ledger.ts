import { z } from "zod";

import type { ContentType } from "../migrations/types";
import type { Management } from "./management";
import type { Script } from "./scripts";

export const ledgerId = "schemaMigration";
const endpoint = `/content_types/${ledgerId}`;
const fields = ["migrationKey", "checksum", "appliedAt"].map((id) => ({
  id,
  localized: false,
  name: id,
  required: true,
  type: id === "appliedAt" ? "Date" : "Symbol",
}));
const record = z.object({
  appliedAt: z.string().datetime(),
  checksum: z.string().regex(/^[a-f0-9]{64}$/u),
  migrationKey: z.string().min(1),
});

export async function history(
  client: Management,
  locale: string,
  existing?: ContentType
) {
  if (!existing) {
    return [];
  }
  if (
    existing.displayField !== "migrationKey" ||
    existing.fields.length !== fields.length ||
    fields.some(
      (field) =>
        !existing.fields.some(
          (item) =>
            item.id === field.id &&
            item.type === field.type &&
            !item.localized &&
            item.required &&
            !item.disabled &&
            !item.omitted
        )
    )
  ) {
    throw new Error("Incompatible schemaMigration content type.");
  }
  if (existing.sys.publishedVersion === undefined) {
    return [];
  }
  const applied: z.infer<typeof record>[] = [];
  const page = z.object({
    items: z.array(z.object({ fields: z.record(z.record(z.unknown())) })),
    total: z.number(),
  });
  while (true) {
    // oxlint-disable-next-line no-await-in-loop -- Fetch the next page by offset.
    const { items, total } = await client.list(
      `/entries?content_type=${ledgerId}&order=sys.id&limit=100&skip=${applied.length}`,
      page
    );
    for (const item of items) {
      applied.push(
        record.parse(
          Object.fromEntries(
            Object.entries(item.fields).map(([id, values]) => [
              id,
              values[locale],
            ])
          )
        )
      );
    }
    if (applied.length === total) {
      break;
    }
    if (!items.length || applied.length > total) {
      throw new Error("Incomplete migration history. Retry status.");
    }
  }
  // oxlint-disable-next-line unicorn/no-array-sort -- Sort a local array on ES2022.
  return applied.sort((a, b) => a.migrationKey.localeCompare(b.migrationKey));
}

export async function ensureLedger(client: Management, existing?: ContentType) {
  const item =
    existing ??
    (await client.put(endpoint, {
      displayField: "migrationKey",
      fields,
      name: "Schema migration",
    }));
  await client.publish(endpoint, item);
}

export async function recordApplied(
  client: Management,
  locale: string,
  script: Script
) {
  const values = {
    appliedAt: new Date().toISOString(),
    checksum: script.checksum,
    migrationKey: script.key,
  };
  const data = Object.fromEntries(
    Object.entries(values).map(([id, value]) => [id, { [locale]: value }])
  );
  // One deterministic draft entry per timestamp, scoped by the CMA environment.
  await client.put(
    `/entries/schema-${script.key.slice(0, 17)}`,
    { fields: data },
    undefined,
    ledgerId
  );
}
