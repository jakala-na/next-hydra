# Merchant Center administration

This composition selects B2B commercetools purchasing and `administration.host=merchant-center` and the `customer-impersonation` add-on. It installs `apps/ct-admin` and the shared registration API/workflow in `apps/api`; it does not install standalone Admin or require Admin Clerk/WorkOS credentials. Clerk remains the customer identity provider for registration and invitation onboarding.

The installed `apps/ct-admin/README.md` includes the complete [registration, deployment and installation checklist](../../apps/ct-admin/README.md#register-deploy-and-install): register the entry point and feature groups, set matching UI/API values, deploy, move to Ready, install for the Project and assign Team permissions. Composition prints a short pointer to the guide; the detailed steps and feature-specific instructions stay in the README. Local code and deployment do not automatically synchronize the Merchant Center registration.

From canonical source:

```sh
pnpm --filter create-next-hydra compose commercetools-merchant-center
pnpm --filter create-next-hydra compose commercetools-merchant-center --check
cp workspaces/commercetools-merchant-center/apps/ct-admin/.env.example workspaces/commercetools-merchant-center/apps/ct-admin/.env.local
```

Keep existing private files when refreshing. Set `apps/ct-admin/.env.local`:

```dotenv
NEXT_PUBLIC_CT_ADMIN_PROJECT_KEY=next-hydra-b2b-demo-6
NEXT_PUBLIC_CT_ADMIN_CLOUD=gcp-us
NEXT_PUBLIC_CT_ADMIN_ENTRY_POINT=admin
NEXT_PUBLIC_API_URL=https://your-public-api.example.com
```

## Configure the backend

The registration API already exists; Merchant Center calls its existing `/api/admin/registrations` endpoints through the commercetools gateway. Configure `apps/api/.env.local`, then start the API before `ct-admin`:

```sh
pnpm --dir workspaces/commercetools-merchant-center --filter api dev:public
```

The gateway requires public HTTPS and cannot reach a private `.localhost` address. Copy the reported tunnel origin into `NEXT_PUBLIC_API_URL` in both `apps/ct-admin/.env.local` and `apps/api/.env.local`. The Portless adapter preserves an explicit `NEXT_PUBLIC_API_URL`; no opt-out flag is required. Keep Portless/ngrok running while Next.js reloads the API environment changes, then restart `ct-admin`. If the tunnel changes, update both values again. Stopping `dev:public` also stops its tunnel; use a separately running tunnel against the API's Portless URL or a stable public endpoint when you need full API restarts without changing the URL. Each workspace and worktree uses its own manually configured API origin. Production uses its stable public API origin.

Use the composed API `.env.example` for provider settings. Required feature settings are:

```dotenv
NEXT_PUBLIC_API_URL=https://your-public-api.example.com
MERCHANT_CENTER_CLOUD=gcp-us
MERCHANT_CENTER_ENTRY_POINT=admin
REGISTRATION_REVIEW_URL=http://localhost:3001/next-hydra-b2b-demo-6/admin/approvals
REGISTRATION_APPROVER_EMAIL=reviewer@example.com
NEXT_PUBLIC_WEB_URL=https://your-storefront.example.com
```

Also provide the commercetools Project key, region, API client ID/secret and runtime scopes from `packages/commerce-commercetools/config/runtime-scopes.ts`; use the same `next-hydra-b2b-demo-6` Project as the app. Registration records use commercetools Custom Objects, so no separate registration database is needed. Provide customer Clerk credentials/webhook settings and Resend sender/token for the existing onboarding and email workflow. The approval host does not change those customer integrations.

`REGISTRATION_REVIEW_URL` is the full route linked in approver emails. For production use `https://mc.us-central1.gcp.commercetools.com/<project>/admin/approvals`. Existing standalone installations can keep `ADMIN_URL`; it supplies a fallback `/registration-approvals` link when `REGISTRATION_REVIEW_URL` is absent.

## Test

```sh
pnpm --dir workspaces/commercetools-merchant-center --filter ct-admin dev
```

Open `http://localhost:3001`, sign in to Merchant Center, and open Registration approvals. The app uses separate `registrations` and `impersonation` permission groups. Default View opens the shell; default Manage grants administration of both screens. Reconnect after changing requested OAuth scopes. For an installed application configure the [permission groups and scopes](../../apps/ct-admin/README.md#permissions) and grant the merchant's team View/Manage access.

Submit a company registration through the B2B storefront connected to this API (or use an existing awaiting-approval record in the same Project). Approve or reject it. An accepted command shows processing while the same Workflow SDK workflow used by standalone Admin finishes provisioning and notifications. Decisions are never automatically retried after an uncertain response; refresh before trying again. Check the reviewer audit, final status and delivered invitation. Use a test recipient because approval provisions real customer/company resources and sends email.

The GraphQL connection screen remains available to verify merchant authentication independently. This definition explicitly selects customer impersonation alongside the automatic B2B approvals feature. Remove the `customer-impersonation` add-on to install approvals alone. B2C can select the same host and impersonation add-on without company registration. Both screens use the shared `NEXT_PUBLIC_API_URL`; the API uses that same origin to validate the Merchant Center token audience. Use the Custom Application’s `impersonation` View permission for lookup and its Manage permission for preparing access; default Manage deliberately grants both features. Reconnect after changing OAuth scopes. Lookup uses the customer auth user ID or exact email. Clerk returns a one-use access link; WorkOS opens its native staff dialog and additionally requires `WORKOS_ENVIRONMENT_ID` on the API server. Preparing a link does not itself establish a session. See [app setup and deployment](../../apps/ct-admin/README.md) for Vercel configuration.

## Test impersonation permissions with a regular team

Use AppKit's registered-app/team local-development mode. Register and install the app with the [permission groups and OAuth scopes](../../apps/ct-admin/README.md#permissions), then create a regular team for this Project. Grant default View plus Customer impersonation View/Manage, and leave default Manage and Registration approvals unassigned. Add a separate user who is not an Organization Administrator or a member of other privileged teams.

Add these values to `apps/ct-admin/.env.local`:

```dotenv
NEXT_PUBLIC_CT_ADMIN_APPLICATION_ID=<registered-app-id>
NEXT_PUBLIC_CT_ADMIN_TEAM_ID=<test-team-id>
```

Keep the registered entry point aligned with `NEXT_PUBLIC_CT_ADMIN_ENTRY_POINT` in ct-admin and `MERCHANT_CENTER_ENTRY_POINT` in API. Restart ct-admin and use a separate browser profile/private window to sign into Merchant Center and the local app as the test user. Impersonation lookup should work while approvals are denied. Remove impersonation Manage from the team to test read-only access, then sign in again. Full instructions and the expected grant mapping are in [restricted-team testing](../../apps/ct-admin/README.md#test-a-restricted-team-locally).

Changing the team/application/scopes invalidates the local session binding; ordinary refreshes preserve it. Leave the Team ID empty to return to the Organization Administrator development flow. No API/tunnel restart is required solely for a ct-admin Team ID change.
