import { dispatchWorkosCompanyMemberInvitationEvent } from "@repo/company-registration/http/company-member-invitations";

// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- This Next route composes the signed webhook handler with its package-owned acceptance callback.
import { makeWorkosWebhookHandler } from "./webhook";

export const POST = makeWorkosWebhookHandler({
  onInvitationEvent: dispatchWorkosCompanyMemberInvitationEvent,
});
