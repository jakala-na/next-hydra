# Commerce administration in Merchant Center

This self-contained Next.js browser application uses native App Router URLs, commercetools UI Kit, TanStack Query and gql.tada. It does not depend on Application Kit, Apollo, Redux or TanStack Router directly. The app recipe owns its complete frontend source: routes under `app/`, screens and shell under `components/`, and browser authentication, routing and data clients under `lib/`. This self-contained Merchant Center host is an intentional exception to the thin-app convention.

Select `administration.host=merchant-center` when an installed feature requests an administration host. The shell requires commercetools, independently of B2B. B2B registration installs approvals automatically; the optional host-neutral `customer-impersonation` add-on installs impersonation for B2B or B2C. Each feature recipe installs its app-owned routes, components, domain dependencies and backend adapter. `lib/features.ts` is composed from these recipes and supplies navigation, permission groups and OAuth scopes. The standalone host is selected with `administration.host=admin`.

When installed, registration approvals provide: list/search/status filters, cursor pagination, deep-linked details, purchasing-policy selection, approval/rejection with a reason, audit identity and workflow progress. Customer impersonation supports exact identity lookup, native session history and an explicit launch handoff through the configured customer identity provider.

This app owns its Merchant Center UI, UI Kit dependencies, browser gateway transport and routing helpers. Provider-neutral registration schemas, HTTP contract/client, permission definitions and review services belong to `company-registration`. The API’s native Merchant Center token verifier and shared native permission mapping remain in the commercetools provider. Both this host and standalone Admin invoke the same Effect review program and Workflow SDK workflow in `apps/api`. The host selects a `RegistrationReviewAccess` adapter:

- Standalone Admin verifies its isolated identity-provider token and organization permission grants.
- Merchant Center forwards requests through `/proxy/forward-to`. The API verifies the gateway's signed exchange token, exact issuer/audience, expiry, Project and application permissions. The reviewer is the verified merchant subject; a client-supplied identity is never trusted. An email is not invented from the token.

The browser hides unavailable actions; the API independently checks `registration.read` or `registration.decide`. The Merchant Center session itself is never accepted as a backend API credential. JWT verification uses JOSE wrapped in Effect. The shared HTTP client uses Effect HttpApi decoders; browser rendering and routing remain React/Next.js.

## Register, deploy and install

Recipe installation copies this app and its selected features into your workspace. The installer links to this checklist. Follow the steps for the features you selected. Configure those groups in Merchant Center yourself: the local declarations in `lib/features.ts` are not automatically synchronized by recipe installation or by deploying the app.

### 1. Choose the entry point and hosting URLs

Choose a descriptive entry point that is available in your commercetools cloud region, for example `commerce-operations`. Enter the segment without a leading slash. It determines both the app's Merchant Center route and its permission names. The unconfigured local code defaults to `admin`; when choosing another value, set `NEXT_PUBLIC_CT_ADMIN_ENTRY_POINT` in this app and `MERCHANT_CENTER_ENTRY_POINT` in the API to that same value. See the [entry point restrictions](https://docs.commercetools.com/merchant-center-customizations/tooling-and-configuration/custom-application-config#entrypointuripath).

Use separate stable public HTTPS origins for the UI and API:

| Setting | Example | Purpose |
| --- | --- | --- |
| Merchant Center Application URL and `NEXT_PUBLIC_CT_ADMIN_URL` | `https://commerce-admin.example.com` | Hosts this Next.js UI and its static assets |
| `NEXT_PUBLIC_API_URL` in ct-admin and API | `https://api.example.com` | Receives forwarded feature requests; also the API's expected exchange-token audience |
| Staff-facing Merchant Center URL | `https://mc.us-central1.gcp.commercetools.com/<project>/commerce-operations` | Where staff open the installed app; this example uses `gcp-us` |

Enter the UI's hosting origin as Application URL, with no Project or entry point appended. Merchant Center forwards those path segments itself. For local-only permission testing, the official guide permits an acceptable placeholder such as `https://example.com`; follow [restricted-team testing](#test-a-restricted-team-locally) and continue using `http://localhost:3001`. A deployed UI is required when opening the app through Merchant Center's hosted navigation. [Proxy routing](https://docs.commercetools.com/merchant-center-customizations/concepts/merchant-center-proxy-router#forward-requests), [local testing](https://docs.commercetools.com/merchant-center-customizations/troubleshooting#granular-permissions-for-local-development).

### 2. Register the app and its requested permissions

Sign into Merchant Center in the selected cloud as an Organization Administrator. Open **Profile → Manage organizations & teams → your Organization → Custom Applications → Configure Custom Applications → Add a Custom Application**. Enter a name and menu label, the chosen entry point and the Application URL. Add a real support contact email and complete its verification. The new application starts in Draft. [Registration instructions](https://docs.commercetools.com/merchant-center/managing-custom-applications#configure-custom-applications).

In the app's requested permissions, configure the default group and each installed feature's additional group using the [scope table below](#permissions). Use the exact group identifiers `registrations` and `impersonation` for their respective installed features. The default group's Manage scopes must include the union of the installed groups' Manage scopes; currently either feature requires `manage_customers`. Both features can request the same platform scope while retaining separate application permissions. If you add menu sublinks, use `approvals` for registration reviews and `impersonation` for customer impersonation, relative to the entry point; include only installed screens.

Copy the generated Application ID. Deploying the UI does not create requested permissions in Merchant Center; save them on this registration. AppKit's optional `config:sync` tooling is a separate integration and is not installed by this recipe. [Permission configuration](https://docs.commercetools.com/merchant-center-customizations/concepts/oauth-scopes-and-user-permissions).

### 3. Configure and deploy the UI and API

Deploy `apps/ct-admin` and the installed `apps/api` as separate Next.js projects, for example on Vercel. Use each app as its project's Root Directory and allow access to workspace packages outside that directory. Preserve the workspace's pnpm installation and the app's `build` command. Use public production endpoints that Merchant Center's proxy can reach without a hosting sign-in interstitial.

Set these values on the **ct-admin deployment before building**, replacing all examples with your values:

```dotenv
NEXT_PUBLIC_CT_ADMIN_CLOUD=gcp-us
NEXT_PUBLIC_CT_ADMIN_PROJECT_KEY=<project-key>
NEXT_PUBLIC_CT_ADMIN_ENTRY_POINT=commerce-operations
NEXT_PUBLIC_CT_ADMIN_APPLICATION_ID=<registered-application-id>
NEXT_PUBLIC_CT_ADMIN_URL=https://commerce-admin.example.com
NEXT_PUBLIC_API_URL=https://api.example.com
```

`NEXT_PUBLIC_CT_ADMIN_PROJECT_KEY` selects the initial local Project; installed access is controlled by the Project grants in Merchant Center. Leave the development-only `NEXT_PUBLIC_CT_ADMIN_TEAM_ID` unset on the deployment. Public values are compiled into the browser bundle: rebuild after changing the Application ID, entry point, hosting URL or API URL.

Set the matching values on the **API deployment**, alongside the provider credentials documented by its installed `.env.example`:

```dotenv
MERCHANT_CENTER_CLOUD=gcp-us
MERCHANT_CENTER_ENTRY_POINT=commerce-operations
NEXT_PUBLIC_API_URL=https://api.example.com
```

When approvals are installed, also set `REGISTRATION_REVIEW_URL` on the API to the full staff-facing approval link, for example `https://mc.us-central1.gcp.commercetools.com/<project>/commerce-operations/approvals`, and configure the approver email, commerce access, customer identity provider and email sender. When impersonation is installed, configure its customer identity provider and storefront handoff; WorkOS additionally needs `WORKOS_ENVIRONMENT_ID`. The API uses those server credentials; the browser uses the Merchant Center identity.

Build and deploy the API and UI. If the final UI origin changed, update both Merchant Center's Application URL and `NEXT_PUBLIC_CT_ADMIN_URL`, then rebuild ct-admin. Keep `NEXT_PUBLIC_API_URL` identical in both deployments when changing the API origin. The app uses Next.js routes and `next build`; retain its shipped routing and proxy configuration rather than applying AppKit's static `index.html` rewrite instructions to this Next.js host.

### 4. Install for the Project, then assign teams

After verifying the contact email and saving the configuration, change the registered app's state to **Ready**. Click **Install application**, choose the Organization, grant access to the intended Projects, and save. Registration and hosting do not install the app into a Project. For local-only testing, complete this same installation with the placeholder URL before using localhost. [Installation instructions](https://docs.commercetools.com/merchant-center/managing-custom-applications#install-a-custom-application).

Open **Manage organizations & teams → your Organization → the regular Team → Permissions**. Select an installed Project, then locate this app under **Custom Applications**. Its registered groups can now be assigned:

| Staff responsibility | Default group | Registration approvals | Customer impersonation |
| --- | --- | --- | --- |
| Approver | View | View and Manage | Unassigned |
| Customer support | View | Unassigned | View and Manage |
| Read-only approval access | View | View | Unassigned |
| Read-only impersonation access | View | Unassigned | View |
| Full app administration | View and Manage | Covered by our app's default Manage policy | Covered by our app's default Manage policy |

Assign only the installed features needed by each team. Default Manage grants all installed feature actions in this application; default View grants shell access. Use a separate non-Administrator user for restricted-access testing and obtain a fresh session after changing permissions. [Assign Team permissions](https://docs.commercetools.com/merchant-center/managing-custom-applications#assign-team-permissions).

If the app is missing from Teams, check its Ready state, installation and the Project selected on the Team permissions page. If only default permissions are shown, add the installed features' additional groups to the app registration. Neither issue is resolved by redeploying the same UI code.

### 5. Verify through Merchant Center

Open `https://<your-merchant-center-host>/<project>/<entry-point>`. Check the GraphQL connection screen, each installed screen, navigation and a full refresh/deep link. With regular test users, verify that the allowed feature loads and the other feature is denied; View-only access must not allow decisions or preparation of customer access. Use deliberate test records when testing approvals, because they provision resources and send notifications, or impersonation, because it prepares a real customer-session handoff.

Merchant Center serves the application document through its own host and applies security headers. The Next proxy adds a script nonce and the UI asset origin to CSP. A local build does not verify the hosted proxy's CSP merging or Next.js navigation. Verify scripts, styles, navigation and the selected API handoff in the deployed environment before treating that deployment as production verified. [Proxy protocol](https://docs.commercetools.com/merchant-center-customizations/concepts/merchant-center-proxy-router), [API integration](https://docs.commercetools.com/merchant-center-customizations/concepts/integrate-with-your-own-api).

## Development

From your installed workspace root, configure `apps/ct-admin/.env.local` using its `.env.example`, then start the app:

```sh
pnpm --filter ct-admin dev
```

Open `http://localhost:3001`. Merchant Center's development login returns to `/:projectKey/:entryPoint/oidc/callback` on port 3001. A live port-3002 experiment returned to 3001; Portless is therefore reserved for the backend and storefront in this proof.

Expose the API through a public HTTPS tunnel, for example with `pnpm --filter api dev:public`. Set its reported origin manually as `NEXT_PUBLIC_API_URL` in both `apps/ct-admin/.env.local` and `apps/api/.env.local`. An explicit `NEXT_PUBLIC_API_URL` is preserved by the existing Portless adapter; no opt-out flag is required. Keep Portless/ngrok running while Next.js reloads the API's environment changes; restart `ct-admin` after changing its origin. Stopping `dev:public` also stops its tunnel. To keep a tunnel alive across full API restarts, run it separately against the API's Portless URL or use a stable public endpoint. The Merchant Center app uses the normal Next.js development command.

`NEXT_PUBLIC_API_URL` must have the same public HTTPS API app origin in both deployments, for example `https://api.example.com`: approvals use `/api/admin/registrations`, impersonation uses `/impersonation`, and the API validates Merchant Center exchange tokens against that origin as their audience. Public settings are inlined into the frontend build; restart/rebuild after changing the origin. The browser requires no commerce client secret or Admin Clerk/WorkOS credentials. The API still needs its own commerce, customer-identity and email configuration.

## Permissions

Feature recipes declare separate native permission groups for approvals and impersonation. The app's default Manage permission deliberately grants full administration of every installed feature; default View opens the shell only. This is our application policy, not an Organization-administrator role-name check.

Permission names derive from the registered entry point. For the example `commerce-operations`, the browser and API apply the same mapping:

| Signed permission | Access |
| --- | --- |
| `canViewCommerceOperations` | Enter the app; no feature data by itself |
| `canManageCommerceOperations` | Read and manage every installed feature |
| `canViewCommerceOperationsRegistrations` | Read registration requests |
| `canManageCommerceOperationsRegistrations` | Read, approve and reject registration requests |
| `canViewCommerceOperationsImpersonation` | Find customers and read assisted-session history |
| `canManageCommerceOperationsImpersonation` | Read impersonation data and prepare customer access |

The API verifies the exchange token's signature, issuer, audience, expiry and Project before applying these grants. An API permission failure does not erase the Merchant Center session. The default Manage grant is always evaluated as application-wide authority, rather than enabled as a fallback when feature claims are missing.

Configure only the groups belonging to installed features:

| Native group | View OAuth scopes | Manage OAuth scopes |
| --- | --- | --- |
| Default | `view_products` | Union of installed groups' Manage scopes; currently `manage_customers` |
| `registrations` | `view_customers` | `manage_customers` |
| `impersonation` | `view_customers` | `manage_customers` |

Feature recipes own their group scopes. The app combines their Manage scopes into the default group's Manage scopes, so app-wide administrators have the platform access needed by the installed features. `manage_customers` includes the corresponding customer read access. Native View and Manage scope lists accept `view_*` and `manage_*` values respectively; do not put View scopes into the default Manage list.

Assign approvers default View plus Registration approvals View/Manage. Assign support staff default View plus Customer impersonation View/Manage. Reserve default View/Manage for users intended to administer the entire app. Users belonging to multiple teams can have broader effective permissions; use a separate non-Administrator user to verify restricted access.

## Test a restricted team locally

Follow AppKit's [granular permissions for local development](https://docs.commercetools.com/merchant-center-customizations/troubleshooting#granular-permissions-for-local-development). No application deployment is required for this local procedure.

1. In Merchant Center, configure a Custom Application with the entry point used by this app, its default OAuth scopes and the installed feature groups from the table above. Register it, verify its contact email, move it to Ready and install it for the test Project. The local-development guide permits an acceptable placeholder Application URL while the app is not deployed.
2. Copy the registered application ID. Create a regular team and assign permissions for the same Project. For an impersonation test, grant default View and the `impersonation` group's View/Manage; leave default Manage and the `registrations` group unassigned.
3. Add a separate test user to that team. Keep this user outside the Administrators Team and other teams that grant additional access. Copy the team ID from the Merchant Center team URL.
4. Set these public values in `apps/ct-admin/.env.local`, preserving the existing Project, cloud and API origin:

   ```dotenv
   NEXT_PUBLIC_CT_ADMIN_APPLICATION_ID=<registered-application-id>
   NEXT_PUBLIC_CT_ADMIN_TEAM_ID=<restricted-team-id>
   ```

5. Keep `NEXT_PUBLIC_CT_ADMIN_ENTRY_POINT` equal to the registered app's entry point. The API's `MERCHANT_CENTER_ENTRY_POINT` must match it. If you choose a new entry point during registration, update both settings.
6. Restart the normal `ct-admin` dev command and open `http://localhost:3001` in a separate browser profile or private window signed into Merchant Center as the test user.
7. Complete the local app sign-in. Customer impersonation lookup and its Manage action should be available; Registration approvals should show access denied. Changing the team to View-only impersonation should allow lookup/history and deny preparing access. Sign in again after changing team permissions to obtain fresh grants.

The local client ID and `X-Application-ID` stay `__local:<entryPoint>`. Team testing adds `team_id:<teamId>` and `application_id:<registeredId>` to the OIDC scope and sends `X-Team-Id` on both GraphQL and forwarded API requests. These values ask Merchant Center to enforce the selected team's registered app configuration; the API still authorizes only the signed exchange claims.

A Team ID without a registered application ID is a configuration error. Local sessions are bound to the Project, team, application and requested scopes; changing them requires fresh sign-in. The first sign-in after this update establishes that binding, and normal refreshes retain it. Token renewal preserves the existing binding. Production ignores the development Team ID and uses the native Merchant Center session.

Leave `NEXT_PUBLIC_CT_ADMIN_TEAM_ID` empty for the ordinary Organization Administrator development flow. No custom launcher or automatic tunnel discovery is involved.

## Checks

From the composed workspace:

```sh
pnpm --filter ct-admin typecheck
pnpm --filter ct-admin test
pnpm --filter ct-admin build
```

Run `pnpm --filter ct-admin lint` from canonical source; named workspace files are Git-ignored. Refresh the Merchant Center schema directly from the gateway with `pnpm --filter ct-admin generate`. Set `NEXT_PUBLIC_CT_ADMIN_CLOUD` to choose the cloud; default `gcp-us`. Introspection needs no merchant credential. gql.tada infers operations without per-operation code generation.

## Customer impersonation

The app calls `/impersonation/users`, `/impersonation/sessions` and `/impersonation/launch` on the same API app through the Merchant Center gateway. Both staff screens use `NEXT_PUBLIC_API_URL`; their route paths are supplied by the installed features. The shared exchange-token verifier enforces issuer, audience, Project, expiry and the impersonation permission group or default application Manage grant. Customer-provider credentials remain on the API server. Lookup and launch operate on the customer identity pool configured for this API, rather than querying Composable Commerce Customer IDs. No isolated Admin Clerk/WorkOS credentials are needed.

The selected native auth recipe installs its storefront impersonation notice and logout link. Clerk prepares a short-lived, one-use customer-session link with the verified merchant actor and reason. WorkOS prepares a native dashboard handoff: the operator must have WorkOS team access and supply the final reason there. Set `WORKOS_ENVIRONMENT_ID` on the API server and enable native impersonation for that environment. WorkOS’s actual impersonator may differ from the Merchant Center merchant; native records report the actual session actor.

Launch is explicit and never automatically retried. Prepared links stay in component memory, outside query keys, URLs, storage and logs. A failed or unreadable launch response can mean a link was issued; inspect provider records before requesting another. Unconsumed links may not appear in session history. WorkOS history covers active sessions only and links to its audit view. Native retention follows the identity provider. Live verification of Clerk’s acceptance of an external Merchant Center actor and the configured storefront handoff is still required; local JWT/HTTP tests do not create a customer session.
