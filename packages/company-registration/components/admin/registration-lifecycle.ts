import type { RegistrationStatus as DomainRegistrationStatus } from "../../domain/registration";

export type RegistrationDetailStatus =
  | DomainRegistrationStatus
  | "approval_processing";

export const registrationStatusLabels = {
  approval_processing: "Approval processing",
  approved: "Approved",
  awaiting_approval: "Awaiting approval",
  rejected: "Rejected",
} satisfies Record<RegistrationDetailStatus, string>;

export const registrationStatusFilters = [
  "awaiting_approval",
  "approved",
  "rejected",
] as const satisfies readonly RegistrationDetailStatus[];

export const canDecideRegistration = (status: RegistrationDetailStatus) =>
  status === "awaiting_approval";

export const getRegistrationDecisionUnavailableMessage = (
  status: RegistrationDetailStatus
) => {
  switch (status) {
    case "approval_processing": {
      return "This registration decision is already being processed.";
    }
    case "approved":
    case "rejected": {
      return "This registration is finalized and cannot be updated from the dashboard.";
    }
    case "awaiting_approval": {
      return;
    }
    default: {
      return status satisfies never;
    }
  }
};
