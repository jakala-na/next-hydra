"use client";

import dynamic from "next/dynamic";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { publicKeys } from "../env";
import { createAuthentication } from "../lib/authentication";
import { resolveConfiguration } from "../lib/config";
import type { ApplicationConfiguration } from "../lib/config";
import { features } from "../lib/features";

const additionalOAuthScopes = features.flatMap(
  (feature) => feature.additionalOAuthScopes
);

const env = publicKeys();
const configuration: ApplicationConfiguration = {
  additionalOAuthScopes,
  applicationId: env.NEXT_PUBLIC_CT_ADMIN_APPLICATION_ID,
  cloudIdentifier: env.NEXT_PUBLIC_CT_ADMIN_CLOUD,
  developmentTeamId: env.NEXT_PUBLIC_CT_ADMIN_TEAM_ID,
  entryPointUriPath: env.NEXT_PUBLIC_CT_ADMIN_ENTRY_POINT,
  initialProjectKey: env.NEXT_PUBLIC_CT_ADMIN_PROJECT_KEY,
  oAuthScopes: {
    manage: [
      ...new Set(additionalOAuthScopes.flatMap((group) => group.manage)),
    ],
    view: ["view_products"],
  },
};

const Application = dynamic(async () => await import("./application"), {
  loading: () => <p>Loading administration…</p>,
  ssr: false,
});

export const BrowserApplication = ({
  children,
}: {
  children: React.ReactNode;
}) => (
  <Application
    configuration={configuration}
    key={JSON.stringify(configuration)}
  >
    {children}
  </Application>
);

export const CallbackPage = () => {
  const { projectKey, entryPoint } = useParams<{
    projectKey: string;
    entryPoint: string;
  }>();
  const router = useRouter();
  const started = useRef(false);
  const [callbackError, setCallbackError] = useState<string>();
  useEffect(() => {
    if (started.current) {
      return;
    }
    started.current = true;
    const { hash } = window.location;
    // Scrub the credential before processing either success or failure.
    window.history.replaceState(null, "", window.location.pathname);
    try {
      const environment = resolveConfiguration(
        configuration,
        window.location.origin
      );
      if (entryPoint !== environment.entryPointUriPath) {
        throw new Error("The callback belongs to another application.");
      }
      const authentication = createAuthentication(
        environment,
        window.sessionStorage
      );
      router.replace(authentication.complete(hash, projectKey));
    } catch (error) {
      // oxlint-disable-next-line react/set-state-in-effect -- Report a browser-only OAuth callback failure after processing the URL.
      setCallbackError(
        error instanceof Error
          ? error.message
          : "Merchant Center sign-in failed."
      );
    }
  }, [entryPoint, projectKey, router]);
  return (
    <main>
      <h1>Merchant Center sign-in</h1>
      {callbackError ? (
        <p role="alert">{callbackError}</p>
      ) : (
        <p>Completing sign-in…</p>
      )}
    </main>
  );
};
