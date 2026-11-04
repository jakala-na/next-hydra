# @repo/commerce-b2b

Company purchasing workflows and UI built on `@repo/commerce-core`, `@repo/commerce-core` and `@repo/auth-contract`. Applications supply the commerce and authentication providers.

It owns:

- `companyCommerceContextLayer`: resolve the authenticated customer and verify Store-eligible Business Unit membership, using the selected Business Unit or falling back to the first eligible one;
- `canSelectBusinessUnit`: verify eligibility before accepting a company selection;
- customer-account programs for company overview, invitations, membership administration and member removal;
- the `CustomerAccountMembers` port; Registration implements invitation intent through its consolidated `Invitations` capability at composition;
- `testing/address-book`: the company-scoped in-memory Address Book implementation.

Applications remain composition roots. Web and API explicitly supply `companyCommerceContextLayer` through the `commerceContextLayer` binding to `makeCommerceBaseApp`, alongside their chosen provider and payment Layers. Web separately composes `CommerceCompanyMemberships` and member administration services. Shared checkout does not select a company or require membership administration by itself.

This package also owns customer account pages, member management forms/actions, the Business Unit switcher and company-selection cookies. Its Next.js views use `@repo/commerce-b2b/bindings`, bound to application-owned composition by its recipe. It consumes provider-neutral contracts and shared storefront infrastructure without selecting a provider.

The current Commerce selection brings this package through its registry dependencies. The applications also compose `commerce-b2c` for B2C purchasing. Company-only capabilities explicitly require company authority; having authenticated B2C purchasing authority does not authorize member management or company-owned addresses. Publicly selectable purchasing recipes remain follow-up work.

## Company account permissions

Feature programs use `companyAuthorization.has(permission)` through `hasCompanyPermission`, bound to the verified Commerce principal and the selected `business-unit` scope. Invitation policy uses the same typed definitions and actor scope. The WorkOS and Clerk web compositions supply their metadata permission adapter, reading `app_permissions` from the current verified session. No company roles or memberships are loaded when the shared adapter is constructed.

| Action                              | Required permission          |
| ----------------------------------- | ---------------------------- |
| Invite or add a member              | `company.members.invite`     |
| List, cancel or reissue invitations | `company.invitations.manage` |
| Remove a member                     | `company.members.remove`     |
| Edit company profile                | `company.profile.update`     |

UI visibility uses these checks, and server mutations enforce them independently. Member removal checks provisioning status through a focused internal port and does not require invitation-management permission. Role assignments, inherited memberships, self-removal and final-administrator rules remain domain constraints.

Storefronts need server-managed `application_permissions` metadata exposed as `app_permissions` in verified sessions; see the selected [WorkOS](../auth-workos/README.md) or [Clerk](../auth-clerk/README.md) setup. The grant scope ID is the selected commercetools Business Unit ID or Shopify Company Location ID, with type `business-unit`. A native `admin` role alone grants none of these actions. Missing grants deny; failed permission reads fail closed. Existing users need explicit grants and refreshed sessions. Composition installs definitions and adapters, but does not provision grants or token templates.

Merchant registration review uses the separate Admin realm and its organization permissions. It never uses the shopper's company grant.

Validation:

```sh
pnpm --filter @repo/commerce-b2b test
pnpm --filter @repo/commerce-b2b typecheck
pnpm boundaries
```

Member removal updates the native commerce membership and then the linked auth permissions directly. Failures are returned to the caller; no removal checkpoints are persisted.
