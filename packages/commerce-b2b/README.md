# @repo/commerce-b2b

Company purchasing workflows and UI built on `@repo/commerce-core`, `@repo/commerce-core` and `@repo/auth-contract`. Applications supply the commerce and authentication providers.

It owns:

- `companyCommerceContextLayer`: resolve the authenticated customer and verify Store-eligible Business Unit membership, using the selected Business Unit or falling back to the first eligible one;
- `canSelectBusinessUnit`: verify eligibility before accepting a company selection;
- customer-account programs for company overview, invitations, membership administration and durable member removal;
- the `CustomerAccountMembers` and `CompanyMemberRemovalRecords` ports; Registration continues to implement invitation intent and durable storage at composition;
- `testing/address-book`: the company-scoped in-memory Address Book implementation.

Applications remain composition roots. Web and API explicitly supply `companyCommerceContextLayer` through the `commerceContextLayer` binding to `makeCommerceBaseApp`, alongside their chosen provider and payment Layers. Web separately composes `CommerceCompanyMemberships` and member administration services. Shared checkout does not select a company or require membership administration by itself.

This package also owns customer account pages, member management forms/actions, the Business Unit switcher and company-selection cookies. Its Next.js views use `@repo/commerce-b2b/bindings`, bound to application-owned composition by its recipe. It consumes provider-neutral contracts and shared storefront infrastructure without selecting a provider.

The current Commerce selection brings this package through its registry dependencies. The applications also compose `commerce-b2c` for B2C purchasing. Company-only capabilities explicitly require company authority; having authenticated B2C purchasing authority does not authorize member management or company-owned addresses. Publicly selectable purchasing recipes remain follow-up work.

Validation:

```sh
pnpm --filter @repo/commerce-b2b test
pnpm --filter @repo/commerce-b2b typecheck
pnpm boundaries
```
