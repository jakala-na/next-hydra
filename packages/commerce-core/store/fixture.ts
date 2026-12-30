import { storeConfiguration } from "./index";
import { tenantHeaders } from "./tenant";

/** Simulate the routing proxy for an installed storefront in request tests. */
export function storefrontHeaders(locale: string, origin?: string) {
  const incoming = new Headers();
  if (tenantHeaders) {
    const tenant = storeConfiguration.find(
      (row) => row.locale === locale && row.isDefault
    )?.tenants?.[0];
    if (!tenant) {
      throw new Error(`No default test tenant for ${locale}`);
    }
    incoming.set(tenantHeaders.tenant, encodeURIComponent(tenant));
    if (origin) {
      incoming.set(tenantHeaders.origin, origin);
    }
  }
  return incoming;
}
