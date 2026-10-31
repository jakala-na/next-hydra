# Commercetools Checkout

Provider-owned Complete Checkout for B2C and guest buyers. It uses Commercetools' hosted UI through the Browser SDK, embedded at `/[locale]/checkout`. This is a complete alternative to the application-managed `@repo/commerce-checkout` workflow.

## Compose

```json
{
  "providers": {
    "cms": "contentstack",
    "auth": "workos",
    "commerce": "commercetools"
  },
  "addOns": ["commerce-commercetools-checkout"]
}
```

Clerk is also supported. `workspaces/storefront-commercetools-checkout/next-hydra.json` is the reference definition. Checkout is required: every Commercetools storefront includes exactly one implementation. This selection replaces the default custom checkout assembly with hosted Checkout. Omitting it keeps custom checkout installed, and composition rejects combining the two assemblies. The optional `commerce-commercetools-api` selection independently controls cart/catalog HTTP routes.

The recipe installs Core, B2C accounts/registration, provider checkout modules, thin routes and application composition templates. It omits `commerce-checkout`, its API routes, company registration/admin, and `payments-stripe`. To expose cart and catalog operations to another client, also select `commerce-commercetools-api`. It installs `/api/commerce` and its OpenAPI document in the web app, reusing this recipe’s `CommerceBaseApp` and single-shipping carts. It does not install custom checkout or a separate API app; checkout still uses this provider’s SDK and session workflow. See [cart and catalog HTTP API](../README.md#cart-and-catalog-http-api).

Provider choice and concrete Effect Layers remain explicit in `apps/web/lib/app-runtime.ts`. These bindings replace existing application composition files; checkout workflow code stays in this directory.

## Configure

Configure the usual `COMMERCETOOLS_*` credentials, plus:

```dotenv
COMMERCETOOLS_CHECKOUT_APPLICATION_KEY=your-checkout-application-key
```

The runtime API Client needs `manage_sessions:<projectKey>` in `COMMERCETOOLS_SCOPE`, plus order access (`manage_orders:<projectKey>` or the broader project scope) and the ordinary storefront scopes. The existing project provisioning command creates the default storefront credentials; adding Checkout permissions and configuring its resources are currently manual steps.

In the same Commercetools Project and region, configure at least one Checkout Application and payment Connector. Configure the Application for Complete Checkout, shipping methods, taxes, payment integrations, return URLs and storefront origins as required by the chosen Connector. Composition installs local code; it does not create these remote resources.

The Browser SDK is loaded from the pinned `@commercetools/checkout-browser-sdk@1.7.5` browser script on unpkg. Deployment CSP must permit that script and the Checkout/Connector origins. No OAuth credentials are sent to the browser; only the authorized Checkout Session is returned. A session ID grants checkout access and should not be logged or shared.

## Behavior and boundaries

- The start Action accepts no Cart ID or Customer ID. It resolves Current Cart from the server request, checks Cart Policies and confirms authoritative provider ownership, Store, active state, nonempty items and single shipping before creating a Session.
- Cart creation uses the provider's `checkoutCartsLayer` (`Single`). The default custom checkout uses `cartsLayer` (`Multiple`). Shipping mode remains provider configuration and is absent from domain Cart Snapshot. Existing incompatible carts require adjustment/recreation; the recipe does not migrate carts.
- The SDK owns addresses, shipping selection, payment and order placement. The browser completion event supplies a candidate Order ID. A completion Action reads the Order from Commercetools and verifies Customer/Store ownership. For guests, the anonymous Cart cookie must match `Order.cart.id`; the Action then saves an HttpOnly receipt cookie before clearing the completed Cart cookie. The confirmation page rechecks ownership using either the current buyer or the matching guest receipt grant. A later cart does not invalidate that receipt, and a repeated completion callback cannot clear the newer cart.
- Receipt payment status comes from the server Order (`Paid`, `Failed`, otherwise pending), independently of the custom checkout payment model. Refreshing the receipt rechecks it. No client callback establishes payment confirmation.
- The authorized Session is retained in the current browser tab, scoped to buyer, Store and locale. A refresh resumes that Session. A payment provider return forwards `paymentReference` to the SDK with the original Session and configuration. Missing, expired or mismatched recovery state blocks a new payment attempt and directs the buyer to support. Browser storage must be available before payment starts; completion clears it only after server verification.
- A missing, empty, incompatible or policy-blocked Cart cannot start Checkout. An ambiguous Session POST is never automatically retried. Invalid/expired Session responses remain outcome unknown. SDK errors offer a refresh that preserves the payment return reference and resumes the retained Session. An owned inactive guest cart is treated as finished, allowing the next Add to Cart to create a fresh cart. Secrets and provider diagnostics stay server-side.
- This initial assembly supports B2C and guests. Company buying, mixed purchasing contexts, express payments, payment-only checkout, multiple shipping, order-history UI and cross-device recovery of guest receipts after losing both cookies and browser-tab payment recovery after losing tab storage are outside its scope.

## Verification

Source tests cover cart/session authority, policy rejection, payment-return recovery and SDK configuration, receipt ownership after cart retirement, repeat guest purchases, authoritative payment states, Sessions API payloads, ambiguous outcomes without retries and the real Action procedure serialization boundary. Recipe tests cover both auth providers and exclusion of custom checkout. To check the composed app, run `compose storefront-commercetools-checkout --offline`, then `compose storefront-commercetools-checkout --check --offline` before app tests. A live purchase additionally requires the configured Checkout Application and Connector.

Provider contracts: [integrating Checkout](https://docs.commercetools.com/checkout/installing-checkout), [Browser SDK](https://docs.commercetools.com/checkout/browser-sdk), [API scopes](https://docs.commercetools.com/checkout/scopes).
