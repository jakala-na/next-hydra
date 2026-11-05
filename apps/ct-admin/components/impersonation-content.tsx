"use client";

import CollapsiblePanel from "@commercetools-uikit/collapsible-panel";
import DataTable from "@commercetools-uikit/data-table";
import MultilineTextInput from "@commercetools-uikit/multiline-text-input";
import PrimaryButton from "@commercetools-uikit/primary-button";
import SecondaryButton from "@commercetools-uikit/secondary-button";
import Spacings from "@commercetools-uikit/spacings";
import Text from "@commercetools-uikit/text";
import TextInput from "@commercetools-uikit/text-input";
import { AuthUserId } from "@repo/auth-contract/access-token";
import { IMPERSONATION_REASON_LIMIT } from "@repo/auth-contract/impersonation";
import type { impersonationPermissions } from "@repo/auth-contract/impersonation";
import { ImpersonationRequestError } from "@repo/auth-contract/impersonation-browser-client";
import type { ImpersonationBrowserClient } from "@repo/auth-contract/impersonation-browser-client";
import type { AuthUser } from "@repo/auth-contract/session";
import { useMutation, useQuery } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

const dateLabel = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unavailable"
    : new Intl.DateTimeFormat("en", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
};
interface IdentityRow {
  readonly id: string;
  readonly user: AuthUser;
  readonly onSelect: () => void;
}
function renderSelectCustomer({ onSelect: handleSelect }: IdentityRow) {
  return (
    <SecondaryButton size="10" label="Select customer" onClick={handleSelect} />
  );
}
function LaunchForm({
  client,
  userId,
}: {
  client: ImpersonationBrowserClient;
  userId: string;
}) {
  const [reason, setReason] = useState("");
  const launch = useMutation({
    gcTime: 0,
    mutationFn: async () =>
      await client.launch({
        userId: AuthUserId.make(userId),
        reason: reason.trim(),
      }),
    retry: false,
  });
  const uncertain =
    launch.error instanceof ImpersonationRequestError &&
    launch.error.reason === "outcomeUnknown";
  const enabled =
    reason.trim().length > 0 &&
    reason.trim().length <= IMPERSONATION_REASON_LIMIT &&
    !launch.isPending &&
    !launch.isSuccess &&
    !uncertain;
  return (
    <CollapsiblePanel
      header={
        <CollapsiblePanel.Header>
          Prepare customer access
        </CollapsiblePanel.Header>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (enabled) {
            launch.mutate();
          }
        }}
      >
        <Spacings.Stack scale="m">
          <label htmlFor="impersonation-reason">Reason for access</label>
          <MultilineTextInput
            id="impersonation-reason"
            value={reason}
            isDisabled={launch.isPending || launch.isSuccess || uncertain}
            onChange={(event) => {
              setReason(event.target.value);
            }}
          />
          <Text.Detail tone="secondary">
            Required · maximum {IMPERSONATION_REASON_LIMIT} characters.
          </Text.Detail>
          <Text.Body tone="secondary">
            The customer’s permissions stay in effect. Your staff identity is
            recorded separately. Opening the link replaces the shopper session
            in that browser.
          </Text.Body>
          <Spacings.Inline>
            <PrimaryButton
              size="10"
              type="submit"
              label={launch.isPending ? "Preparing…" : "Prepare impersonation"}
              isDisabled={!enabled}
            />
          </Spacings.Inline>
          {launch.isError && <p role="alert">{launch.error.message}</p>}
          {launch.data && (
            <Spacings.Stack scale="m">
              <Text.Body>
                {launch.data.mode === "providerDashboard"
                  ? "Continue in WorkOS. Its native dialog requires WorkOS team access and the final reason. This link has not started a customer session."
                  : "Open this short-lived, one-use link to start the customer session. It is held only on this screen."}
              </Text.Body>
              <Spacings.Inline>
                <a
                  href={launch.data.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {launch.data.mode === "providerDashboard"
                    ? "Open WorkOS impersonation"
                    : "Open customer session"}
                </a>
              </Spacings.Inline>
              <Spacings.Inline>
                <SecondaryButton
                  size="10"
                  label="Clear prepared link"
                  onClick={() => {
                    launch.reset();
                    setReason("");
                  }}
                />
              </Spacings.Inline>
            </Spacings.Stack>
          )}
        </Spacings.Stack>
      </form>
    </CollapsiblePanel>
  );
}
function SessionHistory({
  client,
  userId,
  contextKey,
}: {
  client: ImpersonationBrowserClient;
  userId: string;
  contextKey: string;
}) {
  const [cursors, setCursors] = useState<readonly (string | undefined)[]>([
    undefined,
  ]);
  const cursor = cursors.at(-1);
  const history = useQuery({
    queryFn: async () => await client.history(userId, cursor),
    queryKey: ["impersonation", contextKey, userId, "history", cursor],
    retry: false,
  });
  return (
    <CollapsiblePanel
      header={
        <CollapsiblePanel.Header>
          Impersonation sessions
        </CollapsiblePanel.Header>
      }
    >
      <Spacings.Stack scale="m">
        <Text.Body tone="secondary">
          Session records come from the configured identity-provider audit
          source. Preparing a link is not a completed session; unconsumed links
          might not appear here.
        </Text.Body>
        {history.isPending && <Text.Body>Loading sessions…</Text.Body>}
        {history.isError && <p role="alert">{history.error.message}</p>}
        {history.data && (
          <>
            {history.data.coverage === "active" && (
              <Text.Body>
                This provider lists active sessions only. Ended sessions require
                its audit view or a configured archive.
              </Text.Body>
            )}
            {history.data.auditUrl && (
              <a
                href={history.data.auditUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open provider audit view
              </a>
            )}
            <DataTable
              rows={[...history.data.items]}
              columns={[
                { key: "id", label: "Session" },
                {
                  key: "actor",
                  label: "Staff actor",
                  renderItem: (session) =>
                    `${session.actor.subject ?? session.actor.email} (${session.actor.provider})`,
                },
                {
                  key: "reason",
                  label: "Reason",
                  renderItem: (session) =>
                    session.actor.reason ?? "Not supplied by provider",
                },
                {
                  key: "createdAt",
                  label: "Started",
                  renderItem: (session) => dateLabel(session.createdAt),
                },
                {
                  key: "endedAt",
                  label: "Ends / ended",
                  renderItem: (session) =>
                    dateLabel(session.endedAt ?? session.expiresAt),
                },
                { key: "status", label: "Status" },
              ]}
            />
            {history.data.items.length === 0 && (
              <Text.Body>No impersonation sessions in this page.</Text.Body>
            )}
          </>
        )}
        <Spacings.Inline scale="m">
          <SecondaryButton
            size="10"
            label="Previous"
            isDisabled={cursors.length === 1 || history.isFetching}
            onClick={() => {
              setCursors(cursors.slice(0, -1));
            }}
          />
          <SecondaryButton
            size="10"
            label="Next"
            isDisabled={!history.data?.nextCursor || history.isFetching}
            onClick={() => {
              setCursors([...cursors, history.data?.nextCursor]);
            }}
          />
          <SecondaryButton
            size="10"
            label="Refresh sessions"
            isDisabled={history.isFetching}
            onClick={() => {
              void history.refetch();
            }}
          />
        </Spacings.Inline>
      </Spacings.Stack>
    </CollapsiblePanel>
  );
}
export function ImpersonationContent({
  client,
  contextKey,
  authorization,
}: {
  client: ImpersonationBrowserClient;
  contextKey: string;
  authorization: {
    readonly has: (
      permission: (typeof impersonationPermissions)[number]
    ) => boolean;
  };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const parameters = useSearchParams();
  const query = parameters.get("query") ?? "";
  const userId = parameters.get("userId");
  const [draft, setDraft] = useState(query);
  const lookup = query.trim() ? query : (userId ?? "");
  const canRead = authorization.has("impersonation.read");
  const users = useQuery({
    enabled: canRead && Boolean(lookup),
    queryFn: async () => await client.find(lookup),
    queryKey: ["impersonation", contextKey, "users", lookup],
    retry: false,
  });
  const select = (id: string) => {
    const next = new URLSearchParams(parameters);
    next.set("userId", id);
    router.replace(`${pathname}?${next}`, { scroll: false });
  };
  if (!canRead) {
    return null;
  }
  return (
    <Spacings.Stack scale="l">
      <CollapsiblePanel
        header={
          <CollapsiblePanel.Header>
            Find customer identity
          </CollapsiblePanel.Header>
        }
      >
        <Spacings.Stack scale="m">
          <Text.Body>
            Search by exact email or authentication user ID, rather than the
            commerce Customer ID.
          </Text.Body>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const next = new URLSearchParams({ query: draft.trim() });
              router.replace(`${pathname}?${next}`, { scroll: false });
            }}
          >
            <Spacings.Inline alignItems="center" scale="m">
              <TextInput
                aria-label="Customer identity"
                value={draft}
                placeholder="Exact email or authentication user ID"
                onChange={(event) => {
                  setDraft(event.target.value);
                }}
              />
              <PrimaryButton
                size="10"
                type="submit"
                label="Find customer"
                isDisabled={
                  !draft.trim() || draft.length > 320 || users.isFetching
                }
              />
            </Spacings.Inline>
          </form>
          {users.isFetching && <Text.Body>Finding customer…</Text.Body>}
          {users.isError && <p role="alert">{users.error.message}</p>}
          {users.data && (
            <DataTable
              rows={users.data.map((user) => ({
                id: user.id,
                onSelect: () => {
                  select(user.id);
                },
                user,
              }))}
              columns={[
                {
                  key: "name",
                  label: "Customer",
                  renderItem: (row) =>
                    [row.user.firstName, row.user.lastName]
                      .filter(Boolean)
                      .join(" ") || "Unnamed customer",
                },
                {
                  key: "email",
                  label: "Email",
                  renderItem: (row) => row.user.email ?? "—",
                },
                { key: "id", label: "Authentication user ID" },
                {
                  key: "select",
                  label: "Select",
                  renderItem: renderSelectCustomer,
                },
              ]}
            />
          )}
          {users.data?.length === 0 && (
            <Text.Body>No matching customer identity found.</Text.Body>
          )}
        </Spacings.Stack>
      </CollapsiblePanel>
      {userId && (
        <Spacings.Stack key={userId} scale="l">
          <Text.Headline as="h2">Customer {userId}</Text.Headline>
          {authorization.has("impersonation.start") ? (
            <LaunchForm client={client} userId={userId} />
          ) : (
            <Text.Body>
              You have read-only access to impersonation sessions.
            </Text.Body>
          )}
          <SessionHistory
            client={client}
            userId={userId}
            contextKey={contextKey}
          />
        </Spacings.Stack>
      )}
    </Spacings.Stack>
  );
}
