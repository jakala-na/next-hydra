"use client";

import { ThemeProvider } from "@commercetools-uikit/design-system";
import PrimaryButton from "@commercetools-uikit/primary-button";
import Spacings from "@commercetools-uikit/spacings";
import Text from "@commercetools-uikit/text";
import {
  applicationPermissionKeys,
  permissionChecker,
} from "@repo/commerce-commercetools/merchant-center/permissions";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { IntlProvider } from "react-intl";

import { createAuthentication } from "../lib/authentication";
import type { MerchantCenterAuthentication } from "../lib/authentication";
import {
  createMerchantCenterClient,
  MerchantCenterRequestError,
} from "../lib/client";
import { resolveConfiguration } from "../lib/config";
import type {
  ApplicationConfiguration,
  ApplicationEnvironment,
} from "../lib/config";
import { ApplicationContext } from "../lib/context";
import { applicationContextQuery } from "../lib/graphql";
import { ShellLayout } from "./layout";

import "@commercetools-uikit/design-system/materials/resets.css";

type HostContext = {
  environment: ApplicationEnvironment;
  authentication: MerchantCenterAuthentication;
};

function AuthenticatedApplication({
  host,
  projectKey,
  children,
}: {
  host: HostContext;
  projectKey: string;
  children: React.ReactNode;
}) {
  const client = useMemo(
    () => createMerchantCenterClient({ ...host, projectKey }),
    [host, projectKey]
  );
  const hasSession =
    !host.environment.local || host.authentication.token(projectKey) !== null;
  const query = useQuery({
    enabled: hasSession,
    queryFn: async ({ signal }) =>
      await client.query(
        applicationContextQuery,
        { projectKey },
        { signal, target: "mc" }
      ),
    queryKey: ["merchant-center", projectKey, "context"],
  });
  const signIn = () => {
    const { pathname, search, hash } = window.location;
    window.location.assign(
      host.authentication.loginUrl(projectKey, `${pathname}${search}${hash}`)
    );
  };
  if (!hasSession) {
    return (
      <section className="mc-session-page">
        <Spacings.Stack scale="l">
          <Text.Headline as="h2">Merchant Center sign-in</Text.Headline>
          <Text.Body>Connect your merchant account to this Project.</Text.Body>
          <PrimaryButton
            size="10"
            label="Sign in to Merchant Center"
            onClick={signIn}
          />
        </Spacings.Stack>
      </section>
    );
  }
  if (query.isPending) {
    return <p>Connecting to Merchant Center…</p>;
  }
  if (query.isError) {
    return (
      <section className="mc-session-page">
        <Spacings.Stack scale="l">
          <Text.Headline as="h2">Merchant Center connection</Text.Headline>
          <p role="alert" className="mc-error">
            {query.error.message}
          </p>
          {query.error instanceof MerchantCenterRequestError &&
            query.error.status === 401 && (
              <PrimaryButton
                size="10"
                label="Sign in to Merchant Center"
                onClick={signIn}
              />
            )}
          <PrimaryButton
            size="10"
            label="Try again"
            onClick={() => {
              void query.refetch();
            }}
          />
        </Spacings.Stack>
      </section>
    );
  }
  const { user, project } = query.data;
  if (!user) {
    return (
      <section className="mc-session-page">
        <Spacings.Stack scale="l">
          <p>Sign in to Merchant Center to continue.</p>
          <PrimaryButton
            size="10"
            label="Sign in to Merchant Center"
            onClick={signIn}
          />
        </Spacings.Stack>
      </section>
    );
  }
  if (!project || project.key !== projectKey) {
    return (
      <p role="alert" className="mc-error">
        This Merchant Center session cannot access the selected project.
      </p>
    );
  }
  const permissions = permissionChecker(project.allAppliedPermissions);
  if (
    !permissions.has(
      applicationPermissionKeys(host.environment.entryPointUriPath).View
    )
  ) {
    return (
      <p role="alert" className="mc-error">
        Your team needs View permission for this Custom Application.
      </p>
    );
  }
  return (
    <ApplicationContext value={{ ...host, client, permissions, project, user }}>
      <IntlProvider
        locale={user.language ?? "en"}
        defaultLocale="en"
        messages={{}}
      >
        <ShellLayout>{children}</ShellLayout>
      </IntlProvider>
    </ApplicationContext>
  );
}

function ProjectSession({
  host,
  projectKey,
  children,
}: {
  host: HostContext;
  projectKey: string;
  children: React.ReactNode;
}) {
  // oxlint-disable-next-line react/hook-use-state -- The QueryClient is created once and is never replaced within a project session.
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          mutations: { retry: false },
          queries: { retry: false, staleTime: 30_000 },
        },
      })
  );
  return (
    <QueryClientProvider client={queryClient}>
      <AuthenticatedApplication host={host} projectKey={projectKey}>
        {children}
      </AuthenticatedApplication>
    </QueryClientProvider>
  );
}

const initialize = (configuration: ApplicationConfiguration) => {
  const environment = resolveConfiguration(
    configuration,
    window.location.origin
  );
  const authentication = createAuthentication(
    environment,
    window.sessionStorage
  );
  return { authentication, environment };
};

export default function MerchantCenterApplication({
  configuration,
  children,
}: {
  configuration: ApplicationConfiguration;
  children: React.ReactNode;
}) {
  const { projectKey, entryPoint } = useParams<{
    projectKey: string;
    entryPoint: string;
  }>();
  // oxlint-disable-next-line react/hook-use-state -- Capture browser environment once per host mount.
  const [state] = useState(() => {
    try {
      return { host: initialize(configuration) };
    } catch (error) {
      return {
        error:
          error instanceof Error
            ? error.message
            : "Application configuration is invalid.",
      };
    }
  });
  return (
    <IntlProvider locale="en" messages={{}}>
      <ThemeProvider theme="default" />
      {state.host && entryPoint === state.host.environment.entryPointUriPath ? (
        <ProjectSession
          key={projectKey}
          host={state.host}
          projectKey={projectKey}
        >
          {children}
        </ProjectSession>
      ) : (
        <main className="mc-session-page">
          <h1>Commerce administration</h1>
          <p role="alert" className="mc-error">
            {state.error ?? "This application entry point is not configured."}
          </p>
        </main>
      )}
    </IntlProvider>
  );
}
