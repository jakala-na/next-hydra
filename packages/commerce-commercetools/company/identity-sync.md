# Company identity synchronization

The B2B company recipe installs the company and customer consumer behind API's `/webhooks/commercetools` receiver and installs the Workflow SDK host for identity synchronization. The recipe also contributes its native Subscription definition. Redeploy the sender after changing installed consumers. Connect is an optional transport.

## Metadata and authorization

`application_roles` stores only resource identities and complete role-key sets:

```json
{
  "version": 1,
  "scopes": {
    "business-unit": {
      "unit-a": ["admin", "buyer"],
      "unit-b": ["buyer"]
    }
  }
}
```

Clerk stores this as an object in server-managed public metadata, using null deletion markers when updating removed IDs because its API deep-merges nested objects. WorkOS stores the JSON-encoded value in user metadata. Company names, profiles and selected-company state are omitted. Replacing one scope preserves the user's other Business Units; reconciliation replaces the complete current `business-unit` section and preserves other scope types.

For the B2B customer application, replace the previous `app_permissions` custom claim with `app_roles` (keep unrelated claims as needed). Expose only the role document:

```json
{
  "app_roles": "{{user.public_metadata.application_roles}}"
}
```

For WorkOS the JWT template is `{"app_roles": {{ user.metadata.application_roles }}}`. The decoder accepts the document as an object or a JSON string. Customer Admins do not require Clerk or WorkOS Organizations. The separate Admin application retains its existing authority source and credentials.

Commerce B2B owns the role-to-permission policy. Installed features can contribute additional policies, such as shopping-list permissions, through recipes. Native role keys without a configured application policy grant no actions. B2B `.has()` checks use `app_roles` for the selected Business Unit in both web and HTTP API requests; the previous `app_permissions` claim remains the explicit-grants source for other compositions. Role assignments are refreshed when tokens refresh. Removing a membership is also checked against current native membership by commerce request resolution; do not rely on a stale token alone for immediate revocation.

The Clerk writer bounds this document to 900 UTF-8 bytes, leaving room in the approximately 1.2 KB custom-claim budget for other claims. The WorkOS writer enforces its 600-character ASCII metadata-value limit. Exceeding capacity fails synchronization instead of truncating roles. Larger membership sets require a backend `RoleAssignmentsSource` adapter. Names and other profile data should be loaded from commerce rather than expanding this claim.

## Initial setup

1. Configure API with `COMMERCETOOLS_*` runtime credentials and the customer Auth API credentials (`CLERK_SECRET_KEY` or `WORKOS_API_KEY`). The commerce client needs `view_customers`, `view_business_units`, and `manage_key_value_documents`; standard provisioned runtime credentials already include these.
2. Configure the customer JWT claim above and refresh existing sessions. Existing explicit company grants are not an alternative authority in the role-based B2B composition.
3. Before enabling deliveries for existing companies, seed the reconciliation checkpoints and current user metadata using the composed CLI:

   ```sh
   pnpm --filter cli cli --env-file "$PWD/.env.bootstrap.local" \
     commerce company-identities sync --yes
   ```

   This input must contain both `COMMERCETOOLS_*` runtime credentials and the selected customer Auth API credentials. It does not modify the env file. Rerunning the command reconciles current data, including the saved rosters of existing units.

4. Follow [Connect proxy setup](../connect-proxy/README.md) to deploy with the composed event selection. For an existing installation, use the same deployment key and `--redeploy` to include the new consumer's events. Supply the same `COMMERCETOOLS_WEBHOOK_SECRET` in the CLI input file and API, then verify a sandbox role change after a token refresh.

## Event behavior

The consumer subscribes to Business Unit and Customer create/update/delete resource changes and `BusinessUnitAssociateRemoved` messages. It reads current direct and inherited assignments across the linked Customer's Business Units, preserving unknown role keys for an explicit future policy and omitting inactive units. Inheritance is subject to native eventual consistency; subsequent Business Unit change deliveries reconcile the updated inherited assignments.

The native Customer's `externalId` supplies the Auth User ID. Email never establishes or replaces identity. Customer deletion clears the old user's company roles; relinking clears the prior user's roles and refreshes the new user's roles. Ambiguous native identity links fail synchronization. An identity-provider user must already exist.

Registration, invitation acceptance and member management reconcile from current commercetools assignments before updating identity metadata. The webhook workflow uses the same reconciliation. A deleted former identity has no roles left to clear. If a member still needs reconciliation and the write fails, the workflow records the failure and continues with the other members before retrying.

The receiver returns `202` once Workflow SDK accepts the reconciliation run. If the run cannot be started, the receiver returns `503` so the sender can retry. The workflow receives only the resource ID and any previous Auth User ID or removed Customer IDs needed for reconciliation. Its step uses the selected customer auth provider and the commercetools runtime credentials in API.

The provider stores ID-only checkpoints in the `company-identity-sync` custom-object container, one per Business Unit or Customer. BU checkpoints retain the previous roster so bulk member replacements and unit deletion can clear removed users. Customer checkpoints retain previous Auth User IDs so relinking and deletion can clear old access. Pending affected IDs are saved before metadata writes and removed only after completion, making partial failures resumable. Optimistic versions reject conflicting checkpoint updates. Workflow SDK retries the step after a conflict or other synchronization failure. After writing metadata, the step rereads current assignments and retries reconciliation if they changed.

Initial reconciliation is required for existing resources: a first deletion or bulk removal cannot recover an unknown historical roster from the current native resource. Individual removal messages retain the removed Customer ID as an additional recovery path. The checkpoints are operational synchronization state, not a company or permission authority.

No external resources are provisioned merely by composing the recipe. Source tests verify the adapters and reconciliation logic; sandbox delivery is a separate setup check.
