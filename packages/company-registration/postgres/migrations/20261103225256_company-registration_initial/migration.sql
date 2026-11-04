CREATE TABLE "company_invitations" (
	"id" text PRIMARY KEY,
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	"purpose" text NOT NULL,
	"registration_id" text,
	"business_unit_id" text,
	"provider_invitation_id" text,
	"email_normalized" text NOT NULL,
	"intent" jsonb NOT NULL,
	"issued_by" jsonb NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp(3) with time zone NOT NULL,
	"expires_at" timestamp(3) with time zone,
	"accept_invitation_url" text,
	"accepted_at" timestamp(3) with time zone,
	"accepted_by" jsonb,
	"expired_at" timestamp(3) with time zone,
	"revoked_at" timestamp(3) with time zone,
	"replacement_invitation_id" text,
	"provisioned_membership" jsonb,
	CONSTRAINT "company_invitations_purpose_check" CHECK (("purpose" = 'registration_approval' and "registration_id" is not null and "business_unit_id" is null) or ("purpose" = 'company_member' and "registration_id" is null and "business_unit_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "company_registrations" (
	"id" text PRIMARY KEY,
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	"store_key" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	"submitted_by_auth_user_id" text,
	"company_name" text NOT NULL,
	"company_phone" text,
	"vat_id" text,
	"contact_first_name" text NOT NULL,
	"contact_last_name" text NOT NULL,
	"email" text NOT NULL,
	"email_normalized" text NOT NULL,
	"street_name" text NOT NULL,
	"additional_street_info" text,
	"city" text NOT NULL,
	"region" text,
	"postal_code" text NOT NULL,
	"country" text NOT NULL,
	"requested_decision" text,
	"requested_purchasing_policy" jsonb,
	"decision" jsonb,
	"invitation_id" text,
	"onboarding" jsonb,
	CONSTRAINT "company_registrations_status_check" CHECK ("status" in ('awaiting_approval', 'approval_processing', 'approved', 'rejected'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "company_invitations_provider_idx" ON "company_invitations" ("provider_invitation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "company_invitations_registration_idx" ON "company_invitations" ("registration_id");--> statement-breakpoint
CREATE INDEX "company_invitations_company_idx" ON "company_invitations" ("business_unit_id","created_at","id");--> statement-breakpoint
CREATE INDEX "company_invitations_email_idx" ON "company_invitations" ("business_unit_id","email_normalized");--> statement-breakpoint
CREATE INDEX "company_registrations_updated_idx" ON "company_registrations" ("updated_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "company_registrations_created_idx" ON "company_registrations" ("created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "company_registrations_status_updated_idx" ON "company_registrations" ("status","updated_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "company_registrations_status_created_idx" ON "company_registrations" ("status","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "company_registrations_email_idx" ON "company_registrations" ("email_normalized");--> statement-breakpoint
CREATE INDEX "company_registrations_submitter_idx" ON "company_registrations" ("submitted_by_auth_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "company_registrations_invitation_idx" ON "company_registrations" ("invitation_id");--> statement-breakpoint
ALTER TABLE "company_invitations" ADD CONSTRAINT "company_invitations_cx01DUW1R0Hf_fkey" FOREIGN KEY ("registration_id") REFERENCES "company_registrations"("id");