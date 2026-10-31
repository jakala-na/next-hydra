"use client";

import { SignOutButton, useAuth, useClerk } from "@clerk/nextjs";
import { Effect } from "effect";
import { useState } from "react";

import { signOutWithPreparation } from "../sign-out";

export interface SignOutProps {
  readonly redirectUrl?: string;
  readonly prepareSignOutAction?: () => Promise<void>;
}

function PreparedSignOut({
  redirectUrl = "/",
  prepareSignOutAction,
}: Required<Pick<SignOutProps, "prepareSignOutAction">> & SignOutProps) {
  const clerk = useClerk();
  const { isLoaded, sessionId } = useAuth();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const handleSignOut = async () => {
    setBusy(true);
    setFailed(false);
    await Effect.runPromise(
      signOutWithPreparation({
        prepare: prepareSignOutAction,
        readSessionId: () => clerk.session?.id,
        redirectUrl,
        signOut: async (input) => {
          await clerk.signOut(
            () => {
              // Shopify logout must run in the document, not a Next.js router fetch.
              window.location.assign(input.redirectUrl);
            },
            { sessionId: input.sessionId }
          );
        },
      }).pipe(
        Effect.match({
          onFailure: () => {
            setBusy(false);
            setFailed(true);
          },
          onSuccess: () => undefined,
        })
      )
    );
  };
  return (
    <>
      <button
        disabled={busy || !isLoaded || !sessionId}
        onClick={() => {
          void handleSignOut();
        }}
        type="button"
      >
        {busy ? "Signing out…" : "Sign out"}
      </button>
      {failed ? (
        <p role="alert">Sign-out could not be completed. Please try again.</p>
      ) : null}
    </>
  );
}

export const SignOut = (props: SignOutProps) =>
  props.prepareSignOutAction ? (
    <PreparedSignOut
      {...props}
      prepareSignOutAction={props.prepareSignOutAction}
    />
  ) : (
    <SignOutButton redirectUrl={props.redirectUrl ?? "/"} />
  );
