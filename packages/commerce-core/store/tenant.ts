export interface TenantHeaders {
  readonly tenant: string;
  readonly mounts: string;
  readonly prefix: string;
  readonly origin: string;
}

export const tenantHeaders: TenantHeaders | undefined = undefined;
