# Commerce purchasing composition

Status: proposed design

## Objective

Make Commerce composable for personal, company, and eventually employee purchasing, while preserving the working Commercetools application throughout the migration. Prepare a real integration seam for Shopify hosted checkout without implementing Shopify or a general benefits platform now.

The first implementation slice changes ownership and assembly only. Buyer behavior, authentication requirements, cart ownership, payments, registration, and current named-workspace selections remain as they are until their corresponding migration slice.

## Current facts

- The registry already distinguishes Providers, Packages, Add-ons, Composition Recipes, and Presets. Public Workspace Selections accept `providers` and `addOns`; `kind: recipe` items are internal dependency-graph assemblies, not selectable Add-ons. See [selection model](../../packages/create-next-hydra/src/model.ts) and [registry planner](../../packages/create-next-hydra/src/selection.ts).
- Anonymous shopping exists today. The B2B coupling is principally authenticated commerce: [CommerceContext](../../packages/commerce/services/commerce-context.ts) requires a linked Customer with a Business Unit; [CurrentCart](../../packages/commerce/services/current-cart.ts) selects its authenticated cart in that Buying Context.
- [Commerce runtime construction](../../packages/commerce/runtime/make-commerce-app.ts) always requires company capabilities and application-managed delivery/payment/order capabilities. [Web runtime](../../apps/web/lib/app-runtime.ts) and [API runtime](../../apps/api/lib/commerce/runtime.ts) construct Commercetools clients and the Commercetools/Stripe bridge directly.
- [Commerce registry](../../packages/commerce/registry.json) installs Stripe, registration, company navigation and the API/admin assemblies. Auth providers activate company invitation/registration integrations whenever a Commerce Provider is present.
- [ADR-0004](../../docs/adr/0004-use-next-hydra-over-shadcn-for-workspace-composition.md) intentionally installs complete Commerce and forbids independently selectable catalog/cart/checkout features. This proposal preserves complete purchase workflows but changes the assumption that every Commerce installation includes company workflows and administration. That requires an explicit ADR amendment when the new selections land.

## Design decisions proposed

1. Keep one Commerce Provider per composition. It supplies concrete commerce implementations, not the choice of personal/company/employee purchasing.
2. Keep shared Product, Cart, Money and ordinary purchase concepts in `@repo/commerce`. Extract company-specific workflows behind their own module interfaces as needed; do not fork shared commerce into three engines.
3. Use existing public Add-ons for selectable purchasing workflows. Each Add-on depends on its internal Composition Recipes and complete domain Packages. No new top-level `flavor`, `profile`, `recipes`, or runtime Provider selector is needed.
4. A composition may install several purchasing workflows. A request acts in one verified Purchasing Context, and each Cart belongs to that context. The user confirmed that the target must support blended personal and company purchasing in the same storefront.
5. Checkout execution is an independent integration concern. Initially, the selected Provider brings exactly one supported checkout assembly. Avoid a new checkout Provider Slot or public checkout selector until a real supported choice exists within one Provider.
6. Recipe selection decides which implementations/routes are installed. Domain programs decide who may purchase, what they may buy, price eligibility, allocation rules, and whether checkout can proceed.
7. The application remains the composition root. It chooses concrete provider implementations, wires their dependency Layers and lifetimes, and assembles the installed purchasing workflows. Recipes materialize that application-side composition; they do not move infrastructure selection into domain modules or require an opaque provider-owned application runtime.

## Proposed terminology

These are draft definitions for review, not changes to the accepted glossary yet.

- **Personal Purchasing**: A person purchasing for themselves, either anonymously where allowed or as an authenticated Customer. Customer registration does not require company membership.
- **Company Purchasing**: A verified Customer purchasing in a Business Unit Buying Context, subject to Company Roles and applicable company policies. Retain the existing definition of Buying Context.
- **Employee Purchasing**: Provisionally, a person purchasing for themselves under verified employer-provided entitlements. Employer procurement by an employee remains Company Purchasing. Budget, payroll, sponsorship and approval behavior are unresolved.
- **Purchasing Context**: The verified capacity in which a buyer purchases in a Store. It distinguishes personal activity, company Buying Context, and any future employee entitlement context without treating a browser-selected label as authorization.
- **Application-managed Checkout**: Checkout whose steps, payment authorization and order placement are coordinated by the application's domain programs.
- **Provider-hosted Checkout**: Checkout handed to the commerce provider for buyer interaction and purchase completion, with the application observing authoritative results.

## Recipe catalog

Names are proposed public/local item names, not registered items. Registry IDs will follow existing repository conventions. These maintainer names must not add repository branding to materialized application behavior.

| Item | Kind | Responsibility |
| --- | --- | --- |
| `commerce` | Package | Complete shared commerce implementation, schemas, core programs, public interfaces; no unconditional company/admin or Stripe assembly in the target design |
| `commerce-personal-purchasing` | Add-on | Select a complete personal purchase workflow; depends on shared storefront/account integration recipes |
| `commerce-company-purchasing` | Add-on | Select company purchase workflows; installs company context, company-owned addresses, roles, registration/member integrations and required administration |
| `commerce-employee-purchasing` | Add-on, future | Select verified employee purchasing; only publish after its actual domain and provider support are implemented |
| `commerce-storefront` | Recipe | Shared Product/Cart presentation, commerce navigation and shared request entry points |
| `commerce-personal-web` | Recipe | Personal purchasing routes, account links and personal-cart integrations |
| `commerce-company-web` | Recipe | Company context selection, company account pages and relevant checkout policies |
| `commerce-company-api` / `commerce-company-admin` | Recipes | Company registration/review/member workflows; no longer required just because catalog/cart exists |
| `commerce-commercetools-managed-checkout` | Recipe | Existing application-managed checkout with the Commercetools/Stripe payment integration, delivery planning and order placement |
| `commerce-shopify-hosted-checkout` | Recipe, future | Shopify request/session integration, hosted handoff and authoritative completion observation |
| `commerce-contract-allocations` | Add-on, future | Contract/allocation programs with explicit provider enforcement support; independent of company membership |

Public Add-ons select complete use cases, not separate switches for product cards, cart buttons, shipping steps or payment widgets. Internal recipes may be small when they own a meaningful cross-package integration.

Shared routes have one owner. Company and personal recipes contribute modules into shared application templates; they do not each copy a different implementation over `/checkout`, `app-runtime.ts`, or the Cart provider. Each domain Package retains complete source ownership. Physical package splits are justified by dependency direction and independently meaningful behavior, not by the number of recipe names.

### Dependency shape

```text
Selected Commerce Provider
  -> shared commerce Package + shared storefront recipe
  -> provider-owned checkout integration recipe

Personal Purchasing Add-on
  -> shared commerce Package + personal web/account recipes
  -> selected-provider personal implementation binding

Company Purchasing Add-on
  -> shared commerce Package + complete company domain module(s)
  -> company web/API/admin recipes
  -> selected-auth company identity/invitation integration
  -> selected-commerce company implementation binding

Employee Purchasing Add-on [future]
  -> shared commerce Package + verified employee entitlements
  -> employee web/integration recipes when their behavior is specified
```

The two purchasing Add-ons share the first branch through normal registry dependency deduplication. They do not select another Provider or create a second shared checkout route. Provider/auth pairings activate their integration recipes only after those pairings are implemented and declared compatible.

### Example target Workspace Selections

These use the existing selection vocabulary but reference proposed Add-ons. They will not compose today.

Personal and company purchasing on Commercetools:

```json
{
  "providers": {
    "cms": "contentstack",
    "auth": "workos",
    "commerce": "commercetools"
  },
  "addOns": [
    "commerce-personal-purchasing",
    "commerce-company-purchasing"
  ]
}
```

Future personal purchasing on Shopify:

```json
{
  "providers": {
    "cms": "contentstack",
    "auth": "workos",
    "commerce": "shopify"
  },
  "addOns": ["commerce-personal-purchasing"]
}
```

Auth remains explicit in these examples. Auth-free guest-only compositions and Shopify-as-the-application-auth-provider are separate future decisions, not requirements of this design. Selecting WorkOS or Clerk does not establish Shopify customer-account federation; that needs a tested provider-specific identity integration and applicable Shopify plan/configuration.

## Assembly and dependency direction

The request path is: application request -> verified Purchasing Context -> the context's Current Cart -> policies and selected checkout implementation. Provider transport behavior, credentials and provider revisions remain provider-owned. The application's composition root may explicitly supply a provider client Layer to its concrete capability implementations. Composing such a dependency Layer is not the same as calling provider transport APIs inside a domain program or ordinary route handler.

### Application-owned composition

The application runtime root owns the concrete Layer graph. Provider modules supply implementations and declared dependencies; workflow modules supply their programs and policies; recipes assemble the selected combination as ordinary application source. Personal and company purchasing can share a provider transport Layer while providing different context resolvers, Cart ownership behavior and policies. Buyer-specific state remains request-scoped even when transport infrastructure is shared.

`commercetoolsClientsLayer` is an infrastructure Layer, not itself a raw REST/GraphQL call in a route. Its explicit use in a Commercetools-specific application composition is valid. The problem to remove is a shared, ostensibly interchangeable provider composition that assumes every selected Provider exports that Commercetools-specific Layer and participates in its Stripe bridge.

The application may use a convenient ready-to-use provider Layer or explicitly provide its dependencies. This design does not mandate either granularity. Keep the selection of provider and checkout integrations visible at the application composition root and preserve dependency sharing/lifetimes. Ordinary pages/actions/route handlers consume the assembled domain interfaces; they should not repeatedly construct the infrastructure graph.

- Shared commerce must not require company membership, a company Address Book, company invitation storage, credit or Stripe just to read a Product or mutate a personal Cart.
- Company registration continues to own its existing lifecycle. Split identity projection from company invitation/registration webhook handling; Commerce presence alone must eventually stop activating the whole company workflow.
- Provider-specific payment bridges remain integration modules. In particular, `@repo/payments-stripe` already imports the commerce Provider; moving its bridge into the Commercetools package would create a dependency cycle. A recipe assembles the participating packages at the application root.
- Durable invitation/removal records remain real storage requirements of the company workflow. Shopify metaobjects must not be assumed to implement the existing versioned-store contract. Extract or supply storage independently when that integration is built.
- Public catalog caching is separate from buyer-specific pricing and entitlement observations. A workflow switch re-resolves authorized context and Current Cart; a personal Cart is not relabeled as a company or employee Cart.

### Context selection and Cart invariants

One authenticated person may be both a personal customer and a company buyer. Authentication does not choose their purchasing capacity automatically.

1. A submitted Purchasing Context is a selector. Resolve membership or entitlement server-side before reading its Cart.
2. Preserve existing company Cart selection semantics during the first extraction. Add explicit personal Cart ownership in the personal-purchasing slice.
3. Personal, company and employee Cart references cannot select one another. Store and context identity must agree on every mutation.
4. Context changes refresh catalog/pricing observations and select a different Current Cart. Cart migration/merging requires its own explicit policy; no implicit merge is introduced.
5. Invalid or revoked company membership must not silently fall back to personal purchasing and complete a company purchase under different terms.
6. Allocation ownership is distinct from who clicks Purchase: a limit may belong to a Customer, Business Unit or employee entitlement. That ownership must be modeled explicitly when allocations are implemented.

## Checkout interface

The shared checkout entry resolves either the application-managed workflow or a provider-hosted handoff. Both are complete implementations of purchase progression; their dependencies differ.

Application-managed checkout continues using the current Checkout State, delivery, prepared-payment and order-placement programs. Provider-hosted checkout must not provide fake successful implementations of payment preparation, authorization, delivery planning or `Orders.place` merely to satisfy the current constructor.

The future hosted implementation needs:

- authority over the current Cart and buyer context before obtaining a handoff;
- an allowed provider checkout destination created server-side;
- explicit handoff/pending/confirmed/failed-or-expired observations;
- authoritative order/payment evidence before showing purchase success;
- retry, refresh and reconciliation behavior appropriate to the provider;
- provider-side enforcement of mandatory policies that remain relevant after handoff.

Keep application-managed step state separate from hosted completion observations. A redirect return is not evidence of an Order. Do not publish one universal checkout schema full of optional fields that every caller must interpret.

## Compatibility and planner changes

The current registry can express named Add-on roots, transitive recipes, exact required/conflicting IDs, Provider Slot requirements, package requirements and module bindings. Use those first.

Two limitations must be handled before workflow selections are released:

1. Existing conditional dependencies test only whether Provider Slots are occupied. They cannot activate an auth/company integration only when a particular Add-on is selected. Add a narrow conjunctive selected-ID predicate to conditional dependencies, with monotonic dependency closure until no new items are activated. Discovery must acquire possible conditional artifacts independently from deciding which are installed. Recipes cannot introduce hidden Provider selections.
2. Existing template slot rendering does not enforce a required singleton factory or a non-empty workflow list. Add explicit binding cardinality validation to the renderer/catalog where those requirements are declared. Reject zero purchasing workflows, missing provider/workflow implementations, duplicate workflow handlers and duplicate checkout entries during detached preparation, before workspace publication.

For concreteness, an auth-owned company integration could declare the following metadata after the conditional-dependency extension. `selectedIds` is proposed metadata, not accepted by today's schema:

```json
{
  "conditionalDependencies": [
    {
      "providers": ["auth", "commerce"],
      "selectedIds": ["next-hydra/add-on/commerce-company-purchasing"],
      "items": ["auth-workos-company-purchasing"]
    }
  ]
}
```

All listed conditions are conjunctive. Existing entries retain their current occupied-slot semantics. This condition activates integration code, not company access authorization. Required implementation slots belong to each selected workflow's template/assembly, so one successful personal binding cannot mask a missing company binding.

These are scoped extensions to the current graph and renderer, not a generic capability taxonomy or constraint-solving framework. Concrete provider/workflow integration recipes declare exact compatibility. A selected workflow must have a real provider implementation; unsupported combinations fail rather than installing no-op account, checkout or policy implementations. Once several providers are supported, validate every selected pair explicitly rather than infer compatibility from the absence of a conflict declaration.

At first release, only Commercetools company purchasing is supported. Commercetools personal purchasing becomes supported after its identity/cart implementation and verification. Shopify personal purchasing follows the hosted checkout and customer-session spike. Shopify company purchasing, employee purchasing, and strict allocation enforcement remain unavailable until individually proven.

## Contract allocation position

Static quote prices can later be projected into Shopify catalogs. Contract/allocation data may be projected into app-controlled metafields/metaobjects and enforced by a checkout Validation Function. Shared domain policy can provide storefront feedback, but hosted enforcement must also exist.

A synced remaining balance is not an atomic reservation. The allocation Add-on must distinguish advisory/per-cart checks from strict cumulative consumption. Do not advertise strict enforcement until simultaneous checkout, retry, expiry, cancellation and consumption scenarios are proven. This design neither selects an allocation ledger nor makes that project a prerequisite for core composition work.

## Incremental migration

| Slice | Deliverable | Completion evidence |
| --- | --- | --- |
| 1. Explicit application checkout assembly | Internal Commercetools managed-checkout recipe; Stripe package/env/bindings owned by that recipe in Web and API; concrete Layer wiring stays at application roots | Existing compositions keep the same dependencies, routes and behavior; Commercetools/Stripe assumptions are owned by the selected application integration rather than generic Commerce |
| 2. Company workflow assembly | Move registration, membership, company Address Book, company navigation/admin and auth integrations behind explicit company assemblies; preserve legacy root | Existing B2B/anonymous behavior passes through the extracted assembly; no public retail claim yet |
| 3. Explicit purchasing selection | Introduce public company/personal Add-ons, narrow conditional-ID predicates and binding cardinality checks; implement authenticated personal identity/cart behavior | Explicit company-only, personal-only and blended compositions have intentional routes/dependencies and reject unsupported combinations |
| 4. Hosted checkout spike | Separate managed constructor from hosted contract; implement Shopify personal purchasing in a named reference workspace | Real store purchase and session flow succeeds; ordinary errors, stale data and completion reconciliation exercised; no company/Stripe scaffolding leaks into the Shopify composition |
| 5. Additional business workflows | Employee purchasing and contract/allocation integrations, one independently specified milestone at a time | Verified domain ownership and actual provider enforcement, including cumulative limits where required |

Slice 1 is intentionally useful without designing the complete B2E domain or implementing Shopify. Do not build a fake second checkout implementation to justify a large generic runtime abstraction. Introduce the hosted-specific interface when its concrete spike can test the differences.

## Migration compatibility

- Preserve the current `commerce` dependency root as a transitional complete legacy assembly through slices 1 and 2. Do not make old Workspace Definitions silently become retail-only or lose company access controls.
- At slice 3, update each maintained named definition and Preset to explicitly select its intended purchasing Add-ons. Change the Provider dependency to shared Commerce only in the same release that validates workflow requirements. Old ambiguous maintainer definitions get a precise migration error rather than a new implicit behavioral default.
- Existing scaffolded applications own their copied source. Do not claim automatic Provider switching or upgrades; provide a documented manual migration if needed.
- Amend ADR-0004, the Composition context/README, named-workspace docs and relevant commerce terminology when the new public contract is accepted and implemented. Accepted documentation should not claim future recipes already work.

## Verification

Choose checks per slice. First run focused existing provider/payment/runtime and composition tests, type checking, boundaries, registry ownership checks and `test:environment`. Preserve `NODE_ENV=test` on Vitest scripts. Later planner extensions need tests for conditional closure, artifact acquisition, conflicting/missing bindings, compatibility failure and legacy migration diagnostics.

For application integration or browser verification, compose the named workspace, pass `compose <name> --check` immediately before verification, and target that workspace's server. Existing customer journeys retain their specified behavior during ownership-only refactors. New personal purchasing and context switching require focused customer-journey scenarios when implemented. Materializing a workspace does not itself require a new broad E2E run.

Acceptance examples for later behavior-changing slices:

- An authenticated personal Customer can shop with no Business Unit.
- The same person can separately purchase for an authorized company without sharing Cart authority or prices across contexts.
- Revoked company membership cannot fall through into a personal checkout.
- Personal-only compositions do not install company registration/reviewer apps or require Stripe unless their selected checkout integration uses it.
- Shopify hosted checkout does not run the application's Stripe/order-placement workflow.
- An unimplemented provider/workflow combination fails preparation with an actionable reason.

## Confirmed product choices

- One composed storefront must be able to serve both consumers and company buyers. Selecting company purchasing must not globally disable personal purchasing; selecting both must not collapse their Cart authority or pricing context. The implementation will reach this in slice 3, not the ownership-only first slice.

## Pending product choices

- Whether B2E means personal employee purchases/benefits or employer procurement. The latter may already be Company Purchasing; no separate employee domain should be invented merely from the label.
- Rules for anonymous Cart adoption after personal sign-in, authenticated personal customer creation, and whether company stores permit guest purchasing. Preserve current behavior until each is specified.
- Whether employee purchases share personal Cart ownership or need a distinct entitlement-owned Cart. Resolve before employee checkout exists.

## First actionable slice

See [01-provider-owned-checkout-assembly.md](issues/01-provider-owned-checkout-assembly.md). This design does not authorize implementation of every later slice at once.
