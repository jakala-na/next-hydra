import "server-only";
import { NextCommerce } from "@repo/commerce-b2b/invitation-bindings";
import { CustomerArea } from "@repo/design-system/components/layout/customer-area";
import { getTranslations } from "@repo/i18n";
import type { Locale } from "@repo/i18n/types";
import { Redacted } from "effect";
import { notFound } from "next/navigation";

import { CompanyMemberInvitationForm } from "./company-member-invitation-form";
import { CompanyMembersManagement } from "./company-members-management";
import {
  cancelCompanyMemberInvitation,
  inviteCompanyMember,
  reissueCompanyMemberInvitation,
  removeCompanyMember,
} from "./invitation-actions";
import { getCustomerAccountOverview } from "./programs";

/** Invitations are scoped to the current verified company context, never a submitted company ID. */
export async function CompanyInvitationsPage({
  locale,
}: {
  readonly locale: Locale;
}) {
  const account = await NextCommerce.runPromise(
    getCustomerAccountOverview().pipe(NextCommerce.provide(locale))
  );
  if (!account) {
    notFound();
  }
  const t = await getTranslations({ locale, namespace: "web.customerArea" });
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  return (
    <CustomerArea
      title={t("title")}
      description={t("description")}
      accountLabel={account.companyLabel}
      navigation={[
        { href: `/${locale}/account/orders`, label: t("navigation.orders") },
        {
          current: true,
          href: `/${locale}/account`,
          label: t("navigation.accountManagement"),
        },
        {
          href: `/${locale}/account/company`,
          label: t("companyProfile.title"),
        },
      ]}
    >
      <div className="grid gap-6">
        {account.canManageMembers ? (
          <CompanyMembersManagement
            currentAuthUserId={account.currentAuthUserId}
            members={account.people.members.map((member) => ({
              authUserId: member.authUserId,
              canRemove: member.canRemove,
              customerId: member.customerId,
              email: Redacted.value(member.email),
              firstName: member.firstName
                ? Redacted.value(member.firstName)
                : undefined,
              lastName: member.lastName
                ? Redacted.value(member.lastName)
                : undefined,
              removalUnavailableReason: "provider" as const,
              roles: member.roles,
            }))}
            invitations={account.people.invitations.map((invitation) => ({
              companyMemberInvitationId: invitation.companyMemberInvitationId,
              email: Redacted.value(invitation.inviteeEmail),
              expiresAtLabel: dates.format(invitation.expiresAt),
              firstName: Redacted.value(invitation.firstName),
              lastName: Redacted.value(invitation.lastName),
              roles: invitation.roles,
              status: invitation.status,
            }))}
            removeMemberAction={removeCompanyMember}
            cancelInvitationAction={cancelCompanyMemberInvitation}
            reissueInvitationAction={reissueCompanyMemberInvitation}
          />
        ) : null}
        <CompanyMemberInvitationForm
          canInvite={account.canInvite}
          allowedRoles={["buyer"]}
          inviteAction={inviteCompanyMember}
        />
      </div>
    </CustomerArea>
  );
}
