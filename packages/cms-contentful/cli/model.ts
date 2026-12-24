import { z } from "zod";

import { contentType } from "../migrations/types";
import { ensureLedger, history, ledgerId, recordApplied } from "./ledger";
import type { Management } from "./management";
import { compile } from "./planner";
import { discover } from "./scripts";

const collection = z.object({ items: z.array(contentType), total: z.number() });
const locales = z.object({
  items: z.array(z.object({ code: z.string(), default: z.boolean() })),
});

async function inspect(client: Management, locale: string, directory?: string) {
  const scripts = await discover(directory);
  const languages = await client.list("/locales", locales);
  if (!languages.items.some((item) => item.default && item.code === locale)) {
    throw new Error(`Expected default Contentful locale ${locale}`);
  }
  const current = await client.list("/content_types?limit=1000", collection);
  if (current.items.length !== current.total) {
    throw new Error("Incomplete Contentful schema response.");
  }
  const types = new Map(current.items.map((item) => [item.sys.id, item]));
  const ledger = types.get(ledgerId);
  types.delete(ledgerId);
  const applied = await history(client, locale, ledger);
  for (const [index, entry] of applied.entries()) {
    const script = scripts[index];
    if (
      script?.key !== entry.migrationKey ||
      script.checksum !== entry.checksum
    ) {
      throw new Error(
        `Migration history differs at ${entry.migrationKey}. Restore the original scripts before continuing.`
      );
    }
  }
  const pending = scripts.slice(applied.length);
  const status = {
    applied,
    current: applied.at(-1)?.migrationKey ?? null,
    ledger: ledger?.sys.publishedVersion === undefined ? "install" : "ready",
    pending: pending.map((script) => script.key),
    target: client.target,
  };
  return { ledger, pending, status, types };
}

export async function migrationStatus(
  client: Management,
  locale: string,
  directory?: string
) {
  const { status } = await inspect(client, locale, directory);
  return status;
}

async function prepare(client: Management, locale: string, directory?: string) {
  const { types, ledger, pending, status } = await inspect(
    client,
    locale,
    directory
  );
  for (const item of [...types.values(), ledger]) {
    if (!item) {
      continue;
    }
    const { sys } = item;
    if (
      sys.publishedVersion !== sys.version - 1 &&
      !(
        sys.version === 1 &&
        sys.publishedVersion === undefined &&
        (item === ledger || status.applied.length === 0)
      )
    ) {
      throw new Error(`Review pending changes for ${sys.id} before migrating.`);
    }
  }
  const unactivated = [...types.values()].filter(
    (item) => item.sys.publishedVersion === undefined
  );
  for (const item of unactivated) {
    types.set(item.sys.id, {
      ...item,
      sys: { ...item.sys, publishedVersion: 1, version: 2 },
    });
  }
  const steps = [];
  for (const script of pending) {
    // oxlint-disable-next-line no-await-in-loop -- Each script sees the previous script's projected schema.
    const step = await compile(script, types, locale);
    steps.push({ script, ...step });
  }
  return { ledger, status, steps, unactivated };
}

export async function planModel(
  client: Management,
  locale: string,
  directory?: string
) {
  const { status, steps, unactivated } = await prepare(
    client,
    locale,
    directory
  );
  return {
    ...status,
    activate: unactivated.map((item) => item.sys.id),
    migrations: steps.map(({ script, preview }) => ({
      key: script.key,
      preview,
    })),
  };
}

/* oxlint-disable no-await-in-loop -- Contentful updates use sequential versions and each receipt follows activation. */
export async function ensureModel(
  client: Management,
  locale: string,
  directory?: string
) {
  const { ledger, steps, unactivated } = await prepare(
    client,
    locale,
    directory
  );
  await ensureLedger(client, ledger);
  for (const item of unactivated) {
    await client.publish(`/content_types/${item.sys.id}`, item);
  }
  for (const { script, changes } of steps) {
    for (const { id, previous, data } of changes) {
      const endpoint = `/content_types/${id}`;
      const item = await client.put(endpoint, data, previous);
      await client.publish(endpoint, item);
    }
    await recordApplied(client, locale, script);
  }
  return steps.map((step) => step.script.key);
}
