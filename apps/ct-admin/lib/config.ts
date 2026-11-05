import { cloudHosts } from "@repo/commerce-commercetools/merchant-center/clouds";

export { cloudHosts } from "@repo/commerce-commercetools/merchant-center/clouds";

export type OAuthScopes = {
  readonly view: readonly string[];
  readonly manage: readonly string[];
};

export type ApplicationConfiguration = {
  readonly applicationId?: string | undefined;
  readonly cloudIdentifier: string;
  readonly developmentTeamId?: string | undefined;
  readonly entryPointUriPath: string;
  readonly initialProjectKey?: string | undefined;
  readonly oAuthScopes: OAuthScopes;
  readonly additionalOAuthScopes?: readonly (OAuthScopes & {
    readonly name: string;
  })[];
};

export const resolveConfiguration = (
  configuration: ApplicationConfiguration,
  origin: string
) => {
  const cloud = Object.entries(cloudHosts).find(
    ([identifier]) => identifier === configuration.cloudIdentifier
  );
  if (!cloud) {
    throw new Error("Select a supported Merchant Center cloud identifier.");
  }
  if (
    configuration.entryPointUriPath.length < 2 ||
    configuration.entryPointUriPath.length > 64 ||
    !/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/u.test(configuration.entryPointUriPath)
  ) {
    throw new Error(
      "The application entry point must be a lowercase URL segment."
    );
  }
  const merchantCenterOrigin = `https://mc.${cloud[1]}.commercetools.com`;
  const local = origin === "http://localhost:3001";
  if (!local && origin !== merchantCenterOrigin) {
    throw new Error(
      "Open this application through Merchant Center, or use http://localhost:3001 for development."
    );
  }
  const registeredApplicationId =
    configuration.applicationId?.trim() || undefined;
  const developmentTeamId = local
    ? configuration.developmentTeamId?.trim() || undefined
    : undefined;
  if (developmentTeamId && !registeredApplicationId) {
    throw new Error(
      "Team-restricted local development requires NEXT_PUBLIC_CT_ADMIN_APPLICATION_ID."
    );
  }
  if (!local && !registeredApplicationId) {
    throw new Error(
      "Configure the registered Merchant Center application ID before building."
    );
  }
  const applicationId = local
    ? `__local:${configuration.entryPointUriPath}`
    : registeredApplicationId;
  return {
    ...configuration,
    applicationId,
    applicationIdentifier: local
      ? applicationId
      : `${applicationId}:${configuration.entryPointUriPath}`,
    developmentTeam:
      developmentTeamId && registeredApplicationId
        ? { applicationId: registeredApplicationId, teamId: developmentTeamId }
        : undefined,
    developmentTeamId,
    local,
    mcApiUrl: `https://mc-api.${cloud[1]}.commercetools.com`,
    merchantCenterOrigin,
  };
};

export type ApplicationEnvironment = ReturnType<typeof resolveConfiguration>;
