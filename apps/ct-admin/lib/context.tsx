"use client";

import type { permissionChecker } from "@repo/commerce-commercetools/merchant-center/permissions";
import type { ResultOf } from "gql.tada";
import { createContext, useContext } from "react";

import type { MerchantCenterAuthentication } from "./authentication";
import type { MerchantCenterClient } from "./client";
import type { ApplicationEnvironment } from "./config";
import type { applicationContextQuery } from "./graphql";

type Bootstrap = ResultOf<typeof applicationContextQuery>;
export type MerchantCenterContext = {
  readonly environment: ApplicationEnvironment;
  readonly authentication: MerchantCenterAuthentication;
  readonly client: MerchantCenterClient;
  readonly user: NonNullable<Bootstrap["user"]>;
  readonly project: NonNullable<Bootstrap["project"]>;
  readonly permissions: ReturnType<typeof permissionChecker>;
};

export const ApplicationContext = createContext<MerchantCenterContext | null>(
  null
);

export const useApplicationContext = () => {
  const context = useContext(ApplicationContext);
  if (!context) {
    throw new Error(
      "Merchant Center context is unavailable outside the authenticated application."
    );
  }
  return context;
};

export const useIsAuthorized = (permission: string) =>
  useApplicationContext().permissions.has(permission);
