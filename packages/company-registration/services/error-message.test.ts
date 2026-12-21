import { CommerceAccountUnavailable } from "@repo/commerce-core/services/commerce-accounts";
import { EmailProviderFailure } from "@repo/email";
import { StoreConflict, StoreError } from "@repo/versioned-store";
import { DateTime } from "effect";
import { describe, expect, it } from "vitest";

import { InvitationId, RegistrationId } from "../domain/identity";
import { InvitationPolicyError } from "./company-invitation-policy";
import {
  InvitationConflict,
  InvitationExpired,
  InvitationNotFound,
  InvitationProviderFailure,
} from "./invitations";
import { RegistrationEmailFailure } from "./registration-emails";
import {
  RegistrationQueryFailure,
  RegistrationQueryInvalidCursor,
  RegistrationNotFoundByInvitationId,
} from "./registration-queries";
import {
  RegistrationConcurrentModification,
  RegistrationNotFound,
  RegistrationPersistenceFailure,
  RegistrationTransitionConflict,
} from "./registrations";

const registrationId = RegistrationId.make("registration-1");
const invitationId = InvitationId.make("invitation-1");

const message = "Something went wrong";
const cause = new Error("provider down");

describe("workflow-facing tagged error messages", () => {
  it.each([
    new CommerceAccountUnavailable({ message }),
    new EmailProviderFailure({ cause, message, operation: "send" }),
    new InvitationConflict({ message }),
    new InvitationExpired({
      expiredAt: DateTime.toDateUtc(
        DateTime.makeUnsafe("2026-02-01T00:00:00.000Z")
      ),
      invitationId,
      message,
    }),
    new InvitationNotFound({ invitationId, message }),
    new InvitationPolicyError({ message }),
    new InvitationProviderFailure({ cause, message, operation: "issue" }),
    new RegistrationConcurrentModification({ message, registrationId }),
    new RegistrationEmailFailure({
      cause,
      message,
      notification: "registrant_approved",
    }),
    new RegistrationNotFound({ message, registrationId }),
    new RegistrationNotFoundByInvitationId({ invitationId, message }),
    new RegistrationPersistenceFailure({
      cause,
      message,
      operation: "update",
      reason: "unavailable",
      registrationId,
    }),
    new RegistrationQueryFailure({
      cause,
      message,
      operation: "list",
      reason: "unavailable",
    }),
    new RegistrationQueryInvalidCursor({
      cursor: "bad-cursor",
      message,
      operation: "list",
    }),
    new RegistrationTransitionConflict({
      attemptedDecision: "approved",
      currentState: "rejected",
      message,
      registrationId,
    }),
    new StoreConflict({ key: "registration-1", message, operation: "update" }),
    new StoreError({
      cause,
      key: "registration-1",
      message,
      operation: "read",
      reason: "invalidData",
    }),
  ])("$_tag exposes its message as a native error", (error) => {
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe(message);
  });
});
