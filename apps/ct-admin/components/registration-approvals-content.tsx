"use client";

import CollapsiblePanel from "@commercetools-uikit/collapsible-panel";
import DataTable from "@commercetools-uikit/data-table";
import MultilineTextInput from "@commercetools-uikit/multiline-text-input";
import PrimaryButton from "@commercetools-uikit/primary-button";
import SecondaryButton from "@commercetools-uikit/secondary-button";
import SelectInput from "@commercetools-uikit/select-input";
import Spacings from "@commercetools-uikit/spacings";
import Text from "@commercetools-uikit/text";
import TextInput from "@commercetools-uikit/text-input";
import {
  canDecideRegistration,
  getRegistrationDecisionUnavailableMessage,
  registrationStatusFilters,
  registrationStatusLabels,
} from "@repo/company-registration/components/admin/registration-lifecycle";
import { REGISTRATION_FIELD_LIMITS } from "@repo/company-registration/components/registration-form-schema";
import { RegistrationRequestError } from "@repo/company-registration/http/browser-client";
import type {
  RegistrationBrowserClient,
  RegistrationListInput,
  RegistrationDecisionInput,
} from "@repo/company-registration/http/browser-client";
import type { RegistrationDetailResponse } from "@repo/company-registration/http/registration-api";
import {
  REGISTRATION_READ_PERMISSION,
  REGISTRATION_DECIDE_PERMISSION,
} from "@repo/company-registration/permission-definitions";
import type { RegistrationPermission } from "@repo/company-registration/permission-definitions";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

const message = (error: Error) =>
  error instanceof Error ? error.message : "The registration request failed.";
const formatDate = (date: string) =>
  new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(date));

function RegistrationFacts({
  registration,
}: {
  registration: RegistrationDetailResponse;
}) {
  return (
    <CollapsiblePanel
      header={
        <CollapsiblePanel.Header>Company and contact</CollapsiblePanel.Header>
      }
    >
      <dl className="mc-facts">
        <dt>Company</dt>
        <dd>{registration.companyName}</dd>
        <dt>Contact</dt>
        <dd>
          {registration.contactFirstName} {registration.contactLastName}
        </dd>
        <dt>Email</dt>
        <dd>{registration.email}</dd>
        <dt>Phone</dt>
        <dd>{registration.companyPhone || "—"}</dd>
        <dt>VAT ID</dt>
        <dd>{registration.vatId || "—"}</dd>
        <dt>Address</dt>
        <dd>
          {[
            registration.address.streetName,
            registration.address.additionalStreetInfo,
            registration.address.city,
            registration.address.region,
            registration.address.postalCode,
            registration.address.country,
          ]
            .filter(Boolean)
            .join(", ")}
        </dd>
        <dt>Status</dt>
        <dd>{registrationStatusLabels[registration.status]}</dd>
        <dt>Created</dt>
        <dd>{formatDate(registration.createdAt)}</dd>
        {registration.invitationId && (
          <>
            <dt>Invitation</dt>
            <dd>{registration.invitationId}</dd>
          </>
        )}
        <dt>Updated</dt>
        <dd>{formatDate(registration.updatedAt)}</dd>
        {registration.actorName && (
          <>
            <dt>Reviewed by</dt>
            <dd>
              {registration.actorName}
              {registration.actorEmail ? ` · ${registration.actorEmail}` : ""}
            </dd>
          </>
        )}
        {registration.approvalReason && (
          <>
            <dt>Decision reason</dt>
            <dd>{registration.approvalReason}</dd>
          </>
        )}
      </dl>
    </CollapsiblePanel>
  );
}

interface RegistrationRow {
  readonly id: string;
  readonly registration: RegistrationDetailResponse;
  readonly onReview: () => void;
}

function renderReviewButton({ onReview: handleReview }: RegistrationRow) {
  return (
    <SecondaryButton size="10" label="Open review" onClick={handleReview} />
  );
}

function ReviewForm({
  registration,
  client,
  canDecide,
  onRefresh,
  onChanged,
}: {
  registration: RegistrationDetailResponse;
  client: RegistrationBrowserClient;
  canDecide: boolean;
  onRefresh: () => Promise<boolean>;
  onChanged: () => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [policy, setPolicy] = useState<string>(
    registration.purchasingPolicyKey ?? ""
  );
  const [formError, setFormError] = useState("");
  const decision = useMutation({
    mutationFn: async (choice: "approved" | "rejected") => {
      const input: RegistrationDecisionInput = {
        decision: choice,
        registrationId: registration.registrationId,
      };
      if (registration.status === "awaiting_approval" && reason.trim()) {
        input.reason = reason.trim();
      }
      if (
        registration.status === "awaiting_approval" &&
        choice === "approved" &&
        policy
      ) {
        input.purchasingPolicyKey = policy;
      }
      await client.decide(input);
    },
    onSettled: onChanged,
    retry: false,
  });
  const uncertain =
    decision.error instanceof RegistrationRequestError &&
    decision.error.uncertain;
  const { pendingDecision } = registration;
  const canRecordDecision =
    canDecide && canDecideRegistration(registration.status);
  const enabled =
    canRecordDecision &&
    !decision.isPending &&
    !decision.isSuccess &&
    !uncertain;
  return (
    <Spacings.Stack scale="l">
      <RegistrationFacts registration={registration} />
      <CollapsiblePanel
        header={
          <CollapsiblePanel.Header>Review decision</CollapsiblePanel.Header>
        }
      >
        <Spacings.Stack scale="m">
          {!canDecide && (
            <Text.Body tone="secondary">
              You have read-only access to registration reviews.
            </Text.Body>
          )}
          {!canDecideRegistration(registration.status) && (
            <Text.Body tone="secondary">
              {getRegistrationDecisionUnavailableMessage(registration.status)}
            </Text.Body>
          )}
          {canRecordDecision && (
            <>
              {(registration.purchasingPolicies?.length ?? 0) > 0 && (
                <>
                  <label htmlFor="registration-policy">Purchasing policy</label>
                  <SelectInput
                    id="registration-policy"
                    value={policy}
                    isDisabled={!enabled}
                    placeholder="Select a purchasing policy"
                    options={(registration.purchasingPolicies ?? []).map(
                      (item) => ({ label: item.label, value: item.key })
                    )}
                    onChange={(event) => {
                      setPolicy(
                        registration.purchasingPolicies?.find(
                          (item) => item.key === event.target.value
                        )?.key ?? ""
                      );
                      setFormError("");
                    }}
                  />
                </>
              )}
              <label htmlFor="registration-reason">Reason</label>
              <MultilineTextInput
                id="registration-reason"
                value={reason}
                isDisabled={!enabled}
                onChange={(event) => {
                  setReason(event.target.value);
                }}
              />
              <Text.Detail tone="secondary">
                Optional · maximum {REGISTRATION_FIELD_LIMITS.approvalReason}{" "}
                characters.
              </Text.Detail>
              {formError && <p role="alert">{formError}</p>}
              <Spacings.Inline scale="m">
                <PrimaryButton
                  size="10"
                  label={
                    decision.isPending ? "Saving…" : "Approve registration"
                  }
                  isDisabled={!enabled}
                  onClick={() => {
                    if (
                      reason.trim().length >
                      REGISTRATION_FIELD_LIMITS.approvalReason
                    ) {
                      setFormError(
                        "Shorten the decision reason before continuing."
                      );
                      return;
                    }
                    if (
                      (registration.purchasingPolicies?.length ?? 0) > 0 &&
                      !policy
                    ) {
                      setFormError(
                        "Select a purchasing policy before approving."
                      );
                      return;
                    }
                    decision.mutate("approved");
                  }}
                />
                <SecondaryButton
                  size="10"
                  label="Reject registration"
                  isDisabled={!enabled}
                  onClick={() => {
                    if (
                      reason.trim().length >
                      REGISTRATION_FIELD_LIMITS.approvalReason
                    ) {
                      setFormError(
                        "Shorten the decision reason before continuing."
                      );
                      return;
                    }
                    decision.mutate("rejected");
                  }}
                />
              </Spacings.Inline>
            </>
          )}
          {decision.isError && <p role="alert">{message(decision.error)}</p>}
          {decision.isSuccess && (
            <output>Decision sent to the registration workflow.</output>
          )}
          <Spacings.Inline>
            {canDecide && pendingDecision && (
              <SecondaryButton
                size="10"
                label="Retry decision delivery"
                isDisabled={decision.isPending}
                onClick={() => {
                  decision.mutate(pendingDecision);
                }}
              />
            )}
            <SecondaryButton
              size="10"
              label="Refresh registration"
              isDisabled={decision.isPending}
              onClick={() => {
                const refresh = async () => {
                  if (await onRefresh()) {
                    decision.reset();
                  }
                };
                void refresh();
              }}
            />
          </Spacings.Inline>
        </Spacings.Stack>
      </CollapsiblePanel>
    </Spacings.Stack>
  );
}

export function RegistrationApprovals({
  client,
  contextKey,
  authorization,
}: {
  readonly client: RegistrationBrowserClient;
  readonly contextKey: string;
  readonly authorization: {
    readonly has: (permission: RegistrationPermission) => boolean;
  };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const parameters = useSearchParams();
  const selectedId = parameters.get("registrationId");
  const [status, setStatus] =
    useState<(typeof registrationStatusFilters)[number]>("awaiting_approval");
  const [search, setSearch] = useState("");
  const [draftSearch, setDraftSearch] = useState("");
  const [cursors, setCursors] = useState<readonly (string | undefined)[]>([
    undefined,
  ]);
  const cursor = cursors.at(-1);
  const cache = useQueryClient();
  const rootKey = ["registration-review", contextKey];
  const canRead = authorization.has(REGISTRATION_READ_PERMISSION);
  const canDecide = authorization.has(REGISTRATION_DECIDE_PERMISSION);
  const list = useQuery({
    enabled: canRead,
    queryFn: async () => {
      const input: RegistrationListInput = { limit: 20, status };
      if (search) {
        input.search = search;
      }
      if (cursor) {
        input.cursor = cursor;
      }
      return await client.list(input);
    },
    queryKey: [...rootKey, "list", status, search, cursor],
    refetchInterval: (query) =>
      query.state.data?.items.some(
        (item) => item.status === "approval_processing"
      )
        ? 2000
        : false,
    retry: false,
  });
  const detail = useQuery({
    enabled: canRead && selectedId !== null,
    queryFn: async () => await client.get(selectedId ?? ""),
    queryKey: [...rootKey, "detail", selectedId],
    refetchInterval: (query) =>
      query.state.data?.status === "approval_processing" ? 2000 : false,
    retry: false,
  });
  const select = (id?: string) => {
    const next = new URLSearchParams(parameters);
    if (id) {
      next.set("registrationId", id);
    } else {
      next.delete("registrationId");
    }
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, {
      scroll: false,
    });
  };
  if (!canRead) {
    return (
      <Text.Body>
        You need View permission for Registration approvals. Sign in to Merchant
        Center again if the application’s configured scopes have changed.
      </Text.Body>
    );
  }
  return (
    <Spacings.Stack scale="l">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSearch(draftSearch.trim());
          setCursors([undefined]);
        }}
      >
        <Spacings.Inline alignItems="center" scale="m">
          <SelectInput
            aria-label="Registration status"
            value={status}
            options={registrationStatusFilters.map((item) => ({
              label: registrationStatusLabels[item],
              value: item,
            }))}
            onChange={(event) => {
              const next = registrationStatusFilters.find(
                (item) => item === event.target.value
              );
              if (next) {
                setStatus(next);
                setCursors([undefined]);
              }
            }}
          />
          <TextInput
            aria-label="Search company, contact, or email"
            value={draftSearch}
            placeholder="Search company, contact, or email"
            onChange={(event) => {
              setDraftSearch(event.target.value);
            }}
          />
          <PrimaryButton
            size="10"
            type="submit"
            label="Search"
            isDisabled={list.isFetching}
          />
        </Spacings.Inline>
      </form>
      {list.isPending && <Text.Body>Loading registrations…</Text.Body>}
      {list.isError && <p role="alert">{message(list.error)}</p>}
      {list.data && (
        <>
          <DataTable
            rows={list.data.items.map((registration) => ({
              id: registration.registrationId,
              onReview: () => {
                select(registration.registrationId);
              },
              registration,
            }))}
            columns={[
              {
                key: "companyName",
                label: "Company",
                renderItem: (item) => item.registration.companyName,
              },
              {
                key: "contact",
                label: "Contact",
                renderItem: (item) =>
                  `${item.registration.contactFirstName} ${item.registration.contactLastName} · ${item.registration.email}`,
              },
              {
                key: "status",
                label: "Status",
                renderItem: (item) =>
                  registrationStatusLabels[item.registration.status],
              },
              {
                key: "updatedAt",
                label: "Updated",
                renderItem: (item) => formatDate(item.registration.updatedAt),
              },
              {
                key: "review",
                label: "Review",
                renderItem: renderReviewButton,
              },
            ]}
          />
          {list.data.items.length === 0 && (
            <Text.Body>No registrations match the current filter.</Text.Body>
          )}
          <Spacings.Inline justifyContent="flex-end" scale="m">
            <SecondaryButton
              size="10"
              label="Previous"
              isDisabled={cursors.length === 1 || list.isFetching}
              onClick={() => {
                setCursors(cursors.slice(0, -1));
              }}
            />
            <SecondaryButton
              size="10"
              label="Next"
              isDisabled={!list.data.nextCursor || list.isFetching}
              onClick={() => {
                setCursors([...cursors, list.data?.nextCursor]);
              }}
            />
          </Spacings.Inline>
        </>
      )}
      {selectedId && (
        <>
          <Spacings.Inline justifyContent="flex-end">
            <SecondaryButton
              size="10"
              label="Close review"
              onClick={() => {
                select();
              }}
            />
          </Spacings.Inline>
          {detail.isPending && (
            <Text.Body>Loading registration details…</Text.Body>
          )}
          {detail.isError && <p role="alert">{message(detail.error)}</p>}
          {detail.data && (
            <ReviewForm
              key={detail.data.registrationId}
              registration={detail.data}
              client={client}
              canDecide={canDecide}
              onRefresh={async () => {
                const refreshed = await detail.refetch();
                return !refreshed.isError;
              }}
              onChanged={async () => {
                await cache.invalidateQueries({ queryKey: rootKey });
              }}
            />
          )}
        </>
      )}
    </Spacings.Stack>
  );
}
