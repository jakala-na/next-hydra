"use client";

import PrimaryButton from "@commercetools-uikit/primary-button";
import Spacings from "@commercetools-uikit/spacings";
import Text from "@commercetools-uikit/text";
import { makeImpersonationBrowserClient } from "@repo/auth-contract/impersonation-browser-client";
import { impersonationPermissionChecker } from "@repo/commerce-commercetools/merchant-center/impersonation-permissions";
import { useMemo } from "react";

import { publicKeys } from "../env";
import { useApplicationContext } from "../lib/context";
import { merchantCenterForwardFetch } from "../lib/forward-to";
import { ImpersonationContent } from "./impersonation-content";
import { MainPage } from "./layout";

export function ImpersonationScreen() {
  const { environment, authentication, project, user } =
    useApplicationContext();
  const authorization = impersonationPermissionChecker(
    environment.entryPointUriPath,
    project.allAppliedPermissions
  );
  const endpoint = publicKeys().NEXT_PUBLIC_API_URL;
  const connection = useMemo(() => {
    if (!endpoint) {
      return {
        error:
          "Configure NEXT_PUBLIC_API_URL with the public HTTPS API app origin.",
      };
    }
    try {
      const fetcher = merchantCenterForwardFetch({
        authentication,
        endpoint,
        environment,
        projectKey: project.key,
        resource: "impersonation",
      });
      return {
        client: makeImpersonationBrowserClient(
          `${endpoint.replace(/\/$/u, "")}/impersonation`,
          fetcher
        ),
      };
    } catch {
      return {
        error: "The impersonation API origin must be a public HTTPS URL.",
      };
    }
  }, [endpoint, environment, authentication, project.key]);
  return (
    <MainPage
      title="Customer impersonation"
      subtitle="Find a customer, review assisted sessions and prepare authorized access."
    >
      {!authorization.has("impersonation.read") && (
        <Spacings.Stack scale="m">
          <Text.Body>
            You need Customer impersonation View permission or the application’s
            default Manage permission.
          </Text.Body>
          <Spacings.Inline>
            <PrimaryButton
              size="10"
              label="Reconnect to Merchant Center"
              onClick={() => {
                window.location.assign(
                  authentication.loginUrl(
                    project.key,
                    window.location.pathname + window.location.search
                  )
                );
              }}
            />
          </Spacings.Inline>
        </Spacings.Stack>
      )}
      {connection.client ? (
        <ImpersonationContent
          key={`${user.id}:${project.key}:${endpoint}`}
          client={connection.client}
          contextKey={`${user.id}:${project.key}:${endpoint}`}
          authorization={authorization}
        />
      ) : (
        <Text.Body>{connection.error}</Text.Body>
      )}
    </MainPage>
  );
}
