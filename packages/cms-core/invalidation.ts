import { cmsCacheKeys } from "@repo/next-config/keys";
import type { RevalidationOperations } from "@repo/next-config/revalidation";
import { localization } from "@repo/site-config";

import { referenceChangeTags } from "./cache-dependencies";
import type { ContentKind } from "./cache-dependencies";
import { isCmsPagePath } from "./routing";

export type { RevalidationOperations } from "@repo/next-config/revalidation";

export type VerifyEvent = (request: Request, body: Buffer) => boolean;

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

export async function verifiedBody(
  request: Request,
  verifier: Target["verify"]
) {
  const verify = verifier();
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
  return verify(request, body) ? body : false;
}

export interface Publication {
  id: string;
  kind: ContentKind;
  selectors: string[];
  paths?: readonly unknown[];
  parents: () => Promise<string[]>;
}

interface Target {
  operations: RevalidationOperations;
  verify: () => VerifyEvent | undefined;
  publication: (
    payload: unknown,
    headers: Headers
  ) => Publication | "ignored" | undefined;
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
  operations: { revalidatePath, revalidateTag },
  verify,
  publication,
}: Target) {
  return async function POST(request: Request) {
    const body = await verifiedBody(request, verify).catch(() => undefined);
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
        ...referenceChangeTags(change.kind, change.id),
        ...change.selectors,
      ]);
      for (const tag of tags) {
        revalidateTag(tag, { expire: 0 });
      }
      // next-intl rewrites even the default locale. A new path can also
      // replace a cached miss in any locale that inherits the published value.
      const paths = new Set(change.paths?.filter(isCmsPagePath));
      for (const path of paths) {
        for (const locale of localization.locales) {
          revalidatePath(path === "/" ? `/${locale}` : `/${locale}${path}`);
        }
      }
      for (const id of await change.parents()) {
        const tag = `entry:${id}`;
        if (!tags.has(tag)) {
          revalidateTag(tag, { expire: 0 });
          tags.add(tag);
        }
      }
      return Response.json({
        cacheMode: cmsCacheKeys().CMS_CACHE_MODE,
        invalidated: tags.size + paths.size * localization.locales.length,
      });
    } catch {
      return new Response(null, { status: 503 });
    }
  };
}
