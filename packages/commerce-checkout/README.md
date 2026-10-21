# @repo/commerce-checkout

Application-managed checkout workflows, built on `@repo/commerce-core` and `@repo/payments`.

This package owns `CheckoutSession`, checkout policies and state derivation, payment preparation/authorization, order-placement recovery, and custom order confirmation. Its runtime explicitly adds those capabilities to a shared commerce application. It also owns checkout pages, forms, server action procedures, HTTP contracts and Next.js order-access cookies. Concrete commerce/payment providers and credentials stay in the application composition.

## Application composition

Applications create shared commerce with `makeCommerceBaseApp` from `@repo/commerce-core/runtime/make-commerce-base-app`, then call `makeCheckoutApp` from this package's `runtime` entry point:

```ts
const commerce = makeCommerceBaseApp({
  commerceContextLayer,
  cartPoliciesLayer,
  cartsLayer,
  commerceAccountsLayer,
  productDiscoveryLayer,
});

const checkout = makeCheckoutApp({
  commerce,
  addressBookLayer,
  checkoutPoliciesLayer,
  checkoutPaymentsLayer,
  deliveryPlanningLayer,
  ordersLayer,
});
```

Concrete client and Layer wiring stays in the applications. `checkout.layer` contains stable capabilities; `checkout.provide(request)` supplies request-scoped capabilities. `provideAddressBook` remains independently usable without a Cart cookie. A single resolved Commerce Context and Current Cart are shared across shopping and checkout within the request.

Package-owned Next.js views use `@repo/commerce-checkout/bindings`. The selected recipe aliases that binding to application-owned composition. There are no legacy umbrella exports.

Provider-managed checkout lives in its provider package and complete recipe. Commercetools Checkout uses `commerce-commercetools/checkout` and does not install this package or share its steps, payment preparation, or order-placement workflow.

## Recipe ownership and current scope

`commerce-checkout` installs this provider-neutral package. The Commercetools provider currently selects an internal `commerce-commercetools-custom-checkout` integration recipe. It brings the custom web/API recipe files, the workflow package and the web Stripe environment/dependency bindings. The web/API applications still choose and wire the Commercetools/Stripe bridge explicitly.

Select the `commerce-commercetools-checkout` Add-on for the alternative B2C Complete Checkout assembly. The default remains application-managed checkout. See [the provider guide](../commerce-commercetools/checkout/README.md) for configuration and limits.

## Verification

`pnpm --filter @repo/commerce-checkout test` exercises the moved workflow and explicit composition tests. `typecheck` validates its Effect environment. Application checks require composing and freshness-checking a named workspace first.
