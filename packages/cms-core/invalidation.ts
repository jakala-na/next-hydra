import { cmsCacheKeys } from "@repo/next-config/keys";

import { referenceChangeTags } from "./cache-dependencies";
import type { ContentKind } from "./cache-dependencies";

export type VerifyEvent = (
  headers: Record<string, string>,
  body: Buffer
) => boolean;

export async function readDeliveryPage<T>(
  url: URL,
  headers: HeadersInit,
  schema: { parse: (value: unknown) => T }
): Promise<T> {
  const response = await fetch(url, {
    cache: "no-store",
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(`Delivery API returned HTTP ${response.status}`);
  }
  return schema.parse(await response.json());
}

async function verifiedBody(request: Request, verify?: VerifyEvent) {
  if (!verify || !request.body) {
    return false;
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- Enforce the size limit as the request arrives.
    const { value, done } = await reader.read();
    if (done) {
      break;
    }
    size += value.length;
    if (size > 2_097_152) {
      return false;
    }
    chunks.push(value);
  }
  const body = Buffer.concat(chunks);
  return verify(Object.fromEntries(request.headers), body) ? body : false;
}

export interface Publication {
  id: string;
  kind: ContentKind;
  selectors: string[];
  parents: () => Promise<string[]>;
}

interface Target {
  provider: string;
  verify: () => VerifyEvent | undefined;
  publication: (
    payload: unknown,
    headers: Headers
  ) => Publication | "ignored" | undefined;
  expire: (tag: string) => void;
}

export async function readAll<T>(
  page: (skip: number) => Promise<{ items: T[]; total: number }>
) {
  const rows: T[] = [];
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- A page determines the next offset.
    const { items, total } = await page(rows.length);
    rows.push(...items);
    if (rows.length === total) {
      return rows;
    }
    if (!items.length || rows.length > total) {
      throw new Error("Incomplete CMS inventory.");
    }
  }
}

export function invalidationRoute({
  provider,
  verify,
  publication,
  expire,
}: Target) {
  return async function POST(request: Request) {
    const body = await verifiedBody(request, verify()).catch(() => undefined);
    if (!Buffer.isBuffer(body)) {
      return new Response(null, { status: 401 });
    }
    let change: ReturnType<Target["publication"]>;
    try {
      change = publication(JSON.parse(body.toString("utf-8")), request.headers);
    } catch {
      return new Response(null, { status: 400 });
    }
    if (change === "ignored") {
      return new Response(null, { status: 204 });
    }
    if (!change) {
      return new Response(null, { status: 403 });
    }
    try {
      const tags = new Set([
        ...referenceChangeTags(provider, change.kind, change.id),
        ...change.selectors,
      ]);
      for (const tag of tags) {
        expire(tag);
      }
      for (const id of await change.parents()) {
        const tag = `${provider}:entry:${id}`;
        if (!tags.has(tag)) {
          expire(tag);
          tags.add(tag);
        }
      }
      return Response.json({
        cacheMode: cmsCacheKeys().CMS_CACHE_MODE,
        invalidated: tags.size,
      });
    } catch {
      return new Response(null, { status: 503 });
    }
  };
}
