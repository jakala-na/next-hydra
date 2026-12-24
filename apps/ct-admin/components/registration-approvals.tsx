"use client";

import PrimaryButton from "@commercetools-uikit/primary-button";
import Spacings from "@commercetools-uikit/spacings";
import Text from "@commercetools-uikit/text";
import { registrationPermissionChecker } from "@repo/commerce-commercetools/merchant-center/registration-permissions";
import { makeRegistrationBrowserClient } from "@repo/company-registration/http/browser-client";
import { REGISTRATION_READ_PERMISSION } from "@repo/company-registration/permission-definitions";
import { useMemo } from "react";

import { publicKeys } from "../env";
import { useApplicationContext } from "../lib/context";
import { merchantCenterForwardFetch } from "../lib/forward-to";
import { MainPage } from "./layout";
import { RegistrationApprovals } from "./registration-approvals-content";

export function RegistrationApprovalsScreen() {
  const context = useApplicationContext();
  const { environment, authentication, project } = context;
  const authorization = registrationPermissionChecker(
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
      const client = makeRegistrationBrowserClient(
        endpoint,
        merchantCenterForwardFetch({
          authentication,
          endpoint,
          environment,
          projectKey: project.key,
        })
      );
      return { client };
    } catch {
      return {
        error: "The Registration API endpoint must be a public HTTPS URL.",
      };
    }
  }, [endpoint, environment, authentication, project.key]);
  return (
    <MainPage
      title="Registration approvals"
      subtitle="Review company access requests and record an approval or rejection."
    >
      {!authorization.has(REGISTRATION_READ_PERMISSION) && (
        <Spacings.Stack scale="m">
          <Text.Body>
            Registration reviews require Registration approvals View permission
            or the application’s default Manage permission.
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
        <RegistrationApprovals
          client={connection.client}
          contextKey={`${context.user.id}:${context.project.key}:${endpoint}`}
          authorization={authorization}
        />
      ) : (
        <Text.Body>{connection.error}</Text.Body>
      )}
    </MainPage>
  );
}
