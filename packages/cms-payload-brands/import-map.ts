import {
  AssignTenantFieldTrigger,
  TenantField,
  WatchTenantCollection,
} from "@payloadcms/plugin-multi-tenant/client";
import {
  TenantSelector,
  TenantSelectionProvider,
} from "@payloadcms/plugin-multi-tenant/rsc";
import type { ImportMap } from "payload";

export const brandImportMap: ImportMap = {
  "@payloadcms/plugin-multi-tenant/client#AssignTenantFieldTrigger":
    AssignTenantFieldTrigger,
  "@payloadcms/plugin-multi-tenant/client#TenantField": TenantField,
  "@payloadcms/plugin-multi-tenant/client#WatchTenantCollection":
    WatchTenantCollection,
  "@payloadcms/plugin-multi-tenant/rsc#TenantSelectionProvider":
    TenantSelectionProvider,
  "@payloadcms/plugin-multi-tenant/rsc#TenantSelector": TenantSelector,
};
