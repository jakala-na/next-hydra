import { sql } from "@repo/db/orm";
import {
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "@repo/db/pg-core";

import type { Registration } from "../domain/registration";

const date = (name: string) =>
  timestamp(name, { mode: "date", precision: 3, withTimezone: true });

/** Queryable business fields, with snapshots only for nested domain values. */
export const registrations = pgTable(
  "company_registrations",
  {
    additionalStreetInfo: text("additional_street_info"),
    city: text("city").notNull(),
    companyName: text("company_name").notNull(),
    companyPhone: text("company_phone"),
    contactFirstName: text("contact_first_name").notNull(),
    contactLastName: text("contact_last_name").notNull(),
    country: text("country").notNull(),
    createdAt: date("created_at").notNull(),
    decision: jsonb("decision"),
    email: text("email").notNull(),
    emailNormalized: text("email_normalized").notNull(),
    id: text("id").primaryKey(),
    invitationId: text("invitation_id"),
    onboarding: jsonb("onboarding"),
    postalCode: text("postal_code").notNull(),
    region: text("region"),
    requestedDecision: text("requested_decision").$type<
      "approved" | "rejected"
    >(),
    requestedPurchasingPolicy: jsonb("requested_purchasing_policy"),
    revision: uuid("revision").notNull().defaultRandom(),
    status: text("status").$type<Registration["status"]>().notNull(),
    storeKey: text("store_key").notNull(),
    streetName: text("street_name").notNull(),
    submittedByAuthUserId: text("submitted_by_auth_user_id"),
    updatedAt: date("updated_at").notNull(),
    vatId: text("vat_id"),
  },
  (t) => [
    index("company_registrations_updated_idx").on(
      t.updatedAt.desc(),
      t.id.desc()
    ),
    index("company_registrations_created_idx").on(
      t.createdAt.desc(),
      t.id.desc()
    ),
    index("company_registrations_status_updated_idx").on(
      t.status,
      t.updatedAt.desc(),
      t.id.desc()
    ),
    index("company_registrations_status_created_idx").on(
      t.status,
      t.createdAt.desc(),
      t.id.desc()
    ),
    index("company_registrations_email_idx").on(t.emailNormalized),
    index("company_registrations_submitter_idx").on(t.submittedByAuthUserId),
    uniqueIndex("company_registrations_invitation_idx").on(t.invitationId),
    check(
      "company_registrations_status_check",
      sql`${t.status} in ('awaiting_approval', 'approval_processing', 'approved', 'rejected')`
    ),
  ]
);

/** Invitations are owned here; native company memberships remain provider-owned. */
export const invitations = pgTable(
  "company_invitations",
  {
    acceptInvitationUrl: text("accept_invitation_url"),
    acceptedAt: date("accepted_at"),
    acceptedBy: jsonb("accepted_by"),
    businessUnitId: text("business_unit_id"),
    createdAt: date("created_at").notNull(),
    emailNormalized: text("email_normalized").notNull(),
    expiredAt: date("expired_at"),
    expiresAt: date("expires_at"),
    id: text("id").primaryKey(),
    intent: jsonb("intent").notNull(),
    issuedBy: jsonb("issued_by").notNull(),
    providerInvitationId: text("provider_invitation_id"),
    provisionedMembership: jsonb("provisioned_membership"),
    purpose: text("purpose")
      .$type<"company_member" | "registration_approval">()
      .notNull(),
    registrationId: text("registration_id").references(() => registrations.id),
    replacementInvitationId: text("replacement_invitation_id"),
    revision: uuid("revision").notNull().defaultRandom(),
    revokedAt: date("revoked_at"),
    status: text("status").notNull(),
  },
  (t) => [
    uniqueIndex("company_invitations_provider_idx").on(t.providerInvitationId),
    uniqueIndex("company_invitations_registration_idx").on(t.registrationId),
    index("company_invitations_company_idx").on(
      t.businessUnitId,
      t.createdAt,
      t.id
    ),
    index("company_invitations_email_idx").on(
      t.businessUnitId,
      t.emailNormalized
    ),
    check(
      "company_invitations_purpose_check",
      sql`(${t.purpose} = 'registration_approval' and ${t.registrationId} is not null and ${t.businessUnitId} is null) or (${t.purpose} = 'company_member' and ${t.registrationId} is null and ${t.businessUnitId} is not null)`
    ),
  ]
);
