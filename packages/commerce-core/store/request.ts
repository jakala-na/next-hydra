import "server-only";
import { NextRequestApi } from "@repo/actions/next-request";
import { Effect } from "effect";
import { headers } from "next/headers";

import { CommerceLocale, resolveStore, storesForTenant } from "./index";
import type { StoreKey } from "./index";
import { tenantHeaders } from "./tenant";

async function readHeader(name: string) {
  const incoming = await headers();
  return incoming.get(name);
}

export const tenantStoresEnabled = tenantHeaders !== undefined;

// The tenant routing proxy replaces this header on every storefront request.
// Never infer ownership from cookies, query parameters or a global default.
export function storeFromHeaders(
  locale: string,
  incoming?: Pick<Headers, "get">,
  selectedStoreKey?: StoreKey
) {
  const selection = { locale: CommerceLocale.make(locale), selectedStoreKey };
  if (!tenantHeaders) {
    return resolveStore(selection);
  }
  const tenant = incoming?.get(tenantHeaders.tenant);
  if (!tenant) {
    throw new Error("Missing tenant for storefront request");
  }
  return resolveStore({ ...selection, tenant: decodeURIComponent(tenant) });
}

export async function requestStore(
  locale: string,
  selectedStoreKey?: StoreKey
) {
  return storeFromHeaders(
    locale,
    tenantHeaders ? await headers() : undefined,
    selectedStoreKey
  );
}

export const currentStore = Effect.fn("Commerce.currentStore")(function* (
  locale: string,
  selectedStoreKey?: StoreKey
) {
  const incoming = tenantHeaders
    ? yield* (yield* NextRequestApi).getHeaders()
    : undefined;
  return storeFromHeaders(locale, incoming, selectedStoreKey);
});

export async function storefrontPrefix() {
  return tenantHeaders ? ((await readHeader(tenantHeaders.prefix)) ?? "") : "";
}

export function storefrontOriginFromHeaders(incoming: Pick<Headers, "get">) {
  return tenantHeaders
    ? (incoming.get(tenantHeaders.origin) ?? undefined)
    : undefined;
}

export async function storefrontOrigin() {
  return tenantHeaders
    ? storefrontOriginFromHeaders(await headers())
    : undefined;
}

export async function storefrontChoices() {
  if (!tenantHeaders) {
    return storesForTenant(undefined);
  }
  const slug = await readHeader(tenantHeaders.tenant);
  return slug ? storesForTenant(decodeURIComponent(slug)) : [];
}
