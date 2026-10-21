# @repo/commerce-core

The shared commerce domain and storefront: schemas, capability definitions, catalog discovery and presentation, product views, cart UI and programs, Next.js bindings, server action procedures and cart cookies. This is the baseline implementation, with no dependency on a buying-context package, checkout workflow or provider implementation.

| Package | Owns |
| --- | --- |
| `commerce-core` | Domain schemas and capabilities, shared storefront UI, shopping programs and framework integration |
| `commerce-b2b` | Company buying context, member workflows, account UI and company selection |
| `commerce-b2c` | Personal buying context and its address-book policy |
| `commerce-checkout` | Complete application-managed checkout, including UI, HTTP and order recovery |
| `commerce-commercetools` | Commercetools capability implementations and administration tooling |

Applications select provider Layers and a buying-context resolver through `makeCommerceBaseApp`. They add `makeCheckoutApp` when selecting custom checkout. The application remains the composition root, including for blended personal and company purchasing.

Package-owned views use `@repo/commerce-core/bindings`, which recipes bind to application-owned runtime code. Company UI and custom checkout have separate runtime aliases. Providers import the framework-independent `domain`, `services`, `product` and `store` entry points in core. Import checks prevent those modules from depending on UI or Next.js bindings.

The design system owns visual props, callbacks and slots. Core adapts domain models into those props and owns cart context, action-result handling, connected cart views and product purchase behavior. The design system has no dependency on commerce.

There is no `commerce` umbrella, separate contracts package or compatibility alias. A future provider-managed checkout can supply its own complete package and recipe; it need not implement the custom checkout steps or a shared checkout engine.

Run `pnpm --filter @repo/commerce-core test` and `typecheck` for focused package verification. Repository-wide architecture checks belong to the maintainer tooling and run through `pnpm boundaries`; they are not installed into composed applications. Application checks require a current named workspace composition.
