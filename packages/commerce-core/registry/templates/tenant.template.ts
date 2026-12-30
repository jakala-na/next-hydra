/*{% echo imports %}*/
export interface TenantHeaders {
  readonly tenant: string;
  readonly mounts: string;
  readonly prefix: string;
  readonly origin: string;
}

const headers: readonly TenantHeaders[] = [/*{% echo slots.tenant %}*/];
export const tenantHeaders = headers.at(0);
