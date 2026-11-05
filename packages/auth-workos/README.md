# WorkOS application permissions

Provider-neutral typed manifests live in `auth-contract`, with definitions owned by domain packages. See [typed definitions and recipe composition](../auth-contract/README.md#typed-permission-definitions).

WorkOS provides two authority sources behind `@repo/auth-contract/permissions`. The application chooses the source in its composition:

- `permissionAdapterLayer({ source: "organization" })` uses the authenticated token's native `org_id` and `permissions`. The requested scope must have type `organization` and its ID must match the active organization. This supports the existing Admin permission model.
- `permissionAdapterLayer({ source: "metadata" })` uses the custom `app_permissions` claim populated from server-managed user metadata. It selects the grant for the requested resource type and ID. This requires no WorkOS Organization membership.

Both Layers provide `PermissionAdapter` and require `WorkosPermissionSession`. Neither source falls back to, unions with, or infers authority from the other source. Consumers use the same `Permissions.has(permission)` operation regardless of the chosen model.

```ts
import { Permissions } from "@repo/auth-contract/permissions";
import { permissionAdapterLayer } from "@repo/auth-workos/permissions";
import { workosPermissionSessionLayer } from "@repo/auth-workos/permissions-server";
import { Layer } from "effect";

// Construct context from the authenticated user and verified resource selection.
const permissionsLayer = Permissions.layer(context).pipe(
  Layer.provide(permissionAdapterLayer({ source: "metadata" })),
  Layer.provide(workosPermissionSessionLayer)
);
```

Build the context-bound `Permissions` Layer for each request. The adapter and session-reader Layers can be shared because they read the current request when a check executes. No user's identity or active organization is loaded when those shared Layers are constructed.

`workosPermissionSessionLayer` delegates authentication to the app's existing AuthKit `withAuth()` integration, then uses `getTokenClaims()` only on that authenticated session's access token. It validates that the claims' subject and organization match the session. The existing AuthKit middleware and the app's isolated WorkOS credentials remain required. `getTokenClaims()` by itself does not authenticate arbitrary tokens and is not used as a bearer-token verifier here.

For other transports, supply `WorkosPermissionSession` from their verified token/session context. The existing HTTP bearer-token verifier remains responsible for signature, issuer, audience and expiry checks; feeding unverified claims into this service is invalid. `workosPermissionSessionLayerWith(reader)` also supports a different trusted session reader and dependency injection in tests.

## Metadata format

Write a JSON-encoded `PermissionGrants` document to `user.metadata.application_permissions` using the server-side WorkOS API. The metadata key's value is a string containing this document:

```json
{
  "grants": [
    {
      "permissions": ["members.invite", "orders.viewAll"],
      "scope": { "id": "warehouse-east", "type": "business-unit" }
    },
    {
      "permissions": ["orders.viewAll"],
      "scope": { "id": "warehouse-west", "type": "business-unit" }
    }
  ],
  "version": 1
}
```

Configure the customer WorkOS environment's JWT template to carry that value in a separate custom claim:

```json
{
  "app_permissions": {{ user.metadata.application_permissions }}
}
```

The adapter accepts the document as a JSON string or an already structured claim. The native `permissions` claim remains the organization source. User identity comes from the verified token's `sub`; metadata does not supply a second subject. A missing custom claim or missing scope denies the action. Malformed documents, unsupported versions, duplicate entries for the selected scope and subject mismatches produce `PermissionCheckFailure` rather than silently granting or using another authority source.

Metadata changes are reflected when WorkOS issues or refreshes tokens containing the updated claim, not immediately in already issued tokens. Choose an access-token lifetime/refresh policy appropriate for revocation. This adapter adds no persistent cache and does not claim immediate revocation. Keep grant documents within WorkOS metadata/JWT limits; large authorization sets need a server-side lookup rather than unbounded token claims.

`storefrontPermissionAdapterLayer` binds the metadata adapter to the verified request session. B2B account-management flows use this adapter with the selected Business Unit scope. Admin registration-review checks use the verified native organization permissions, with the active organization retained in both web sessions and verified bearer tokens. Company onboarding initializes company-scoped management grants for the administrator preset, preserves explicit grants on retry, and revokes only the removed company scope. JWT-template provisioning remains a separate setup step. Native commerce membership and operation restrictions still apply. The generic service does not turn an application grant into a new Shopify native role.

Sources: [JWT templates](https://workos.com/docs/authkit/jwt-templates), [user metadata](https://workos.com/docs/authkit/metadata), [organization session claims](https://workos.com/docs/authkit/sessions).

## Provisioning webhooks and Admin configuration

Complete this section when company registration/approval is selected. That composition includes `apps/admin`, `apps/api` and the customer webhook route. Existing-company storefronts can use their package-owned web invitation webhook without these applications.

Create a separate WorkOS project for `apps/admin` with its own credentials, cookie password and callback URL. Keep its cookies host-only too. The API uses `ADMIN_WORKOS_API_KEY` and `ADMIN_WORKOS_CLIENT_ID` from the admin project to verify reviewer access.

From the project root, register the customer webhook using the customer `WORKOS_API_KEY`:

```sh
pnpm --filter cli cli auth provision \
  --api-url <public-api-url> --output auth.env
```

Replace the placeholder before running the command. Relative output paths resolve in `apps/cli`. Configure the returned signing secret in the API application's environment. The endpoint is create-only; an exact existing endpoint can be read on rerun to recover its secret.

For Vercel publication use `--store vercel` and repeat `--environment` for the required deployment environments. The command checks the linked API project and publishes the webhook signing secret there. Existing variables require explicit `--overwrite`; redeploy after publication.

## Scoped company roles

B2B recipes select `storefrontRoleAssignmentsLayer` and the Commerce B2B role policy instead of the explicit-grants adapter. Server-managed `application_roles` contains `{ "version": 1, "scopes": { "business-unit": { "unit-a": ["admin", "buyer"], "unit-b": ["buyer"] } } }`. Expose it as the verified `app_roles` session claim. In the B2B customer session template, replace the previous `app_permissions` claim rather than copying both documents into the token. The role source reads only the requested user's selected scope; native Organization permission checks and the separate Admin application remain independent. Company onboarding/member operations use the same writer as subscription synchronization.

WorkOS JWT template: `{"app_roles": {{ user.metadata.application_roles }}}`. This is a JSON-encoded metadata value; the adapter accepts either string or object claims and enforces the 600-character ASCII value limit.

### Provision storefront session claims

In a workspace using WorkOS, B2B recipes select the scoped-role claim definition from Auth Contract. The CLI translates that definition into the native WorkOS template. B2C without additional claim definitions requires no template changes.

```sh
pnpm --filter cli cli --env-file "$PWD/.env.bootstrap.local" \
  auth claims provision --dry-run
pnpm --filter cli cli --env-file "$PWD/.env.bootstrap.local" \
  auth claims provision --yes
```

The input file must contain the customer environment's `WORKOS_API_KEY`; `ADMIN_WORKOS_API_KEY` is not used. The command adds `app_roles`, removes the superseded B2B `app_permissions` claim, preserves unrelated claims and native expressions, and verifies the saved template. Identical reruns do not write. The env file is input only; this command produces no credentials and requires no output file.

WorkOS has one JWT template per environment. Keep the customer and Admin environments separate. Existing sessions need a token refresh to receive the new claim. Templates with Liquid control blocks (`{% ... %}`) require manual editing; the command refuses them before writing.

Role changes reach existing tokens on refresh. Larger role sets need a backend role source. See [company synchronization](../commerce-commercetools/company/identity-sync.md) for initial reconciliation, event handling and native membership verification.
