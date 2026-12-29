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

import { FeaturedArticlesField } from "./featured-articles-field";

export const brandImportMap: ImportMap = {
  "../cms-payload-brands/featured-articles-field#FeaturedArticlesField":
    FeaturedArticlesField,
  "@payloadcms/plugin-multi-tenant/client#AssignTenantFieldTrigger":
    AssignTenantFieldTrigger,
  "@payloadcms/plugin-multi-tenant/client#TenantField": TenantField,
  "@payloadcms/plugin-multi-tenant/client#WatchTenantCollection":
    WatchTenantCollection,
  "@payloadcms/plugin-multi-tenant/rsc#TenantSelectionProvider":
    TenantSelectionProvider,
  "@payloadcms/plugin-multi-tenant/rsc#TenantSelector": TenantSelector,
};
