# Commerce HTTP API for native clients

Select `commerce-shopify-api` with the Shopify provider. It installs thin routes at the storefront origin under `/api/commerce`; it does not require a separate API deployment, custom checkout, company registration, or reviewer application. The selected storefront recipe supplies the explicit `purchasingMode` in its existing application runtime. B2B and B2C remain separate compositions. `makeShopifyHttpHandler` is package-owned and can also be composed into another Next.js HTTP host with the same `/api/commerce` prefix.

The API can accompany a guest web storefront while serving authenticated native clients. Shared identity-provider setup is installed independently of browser OAuth routes; those routes belong to the authenticated web storefront recipes.

Core owns cart/catalog/Order HTTP schemas and transport programs; the buying domain supplies Order authorization. Shopify owns customer-token validation, native company access, private cart persistence and the hosted-checkout endpoint. The selected Auth Provider supplies bearer verification and `AuthUsers`, a lookup of the verified token subject and primary-email verification status. This lookup does not depend on company onboarding.

Authenticated recipes also require `SHOPIFY_STORE_DOMAIN` and runtime Admin credentials to persist private identity records. Configure `SHOPIFY_ADMIN_CLIENT_ID` and `SHOPIFY_ADMIN_CLIENT_SECRET` for lazy token acquisition and renewal, or `SHOPIFY_ADMIN_ACCESS_TOKEN` alone for a separately managed token. See [runtime Admin credentials](../README.md#runtime-admin-credentials). Use credentials from the same Shopify app that owns the existing company identity records. B2C does not require company registration or company administration routes.

## Request authentication and context

This API requires authenticated shoppers. Existing guest web shopping is unchanged. Native applications authenticate through the selected Clerk or WorkOS application and complete Shopify Customer Account OAuth with PKCE using a registered public mobile client. The shop must use the same configured identity provider. A Clerk/WorkOS token is not a Shopify customer token. The native application owns its mobile OAuth callback, secure token storage and token refresh; the web `/account/authorize` route is not its mobile callback.

Send these headers on every request:

| Header | Value |
| --- | --- |
| `Authorization` | `Bearer <site session token>` from the selected Auth Provider |
| `X-Shopify-Customer-Token` | The Shopify Customer Account access token from mobile OAuth |
| `X-Context-Locale` | A configured locale; the server resolves its default Store and currency |
| `X-Context-Purchasing-Context` | `personal` for B2C, or `company` for B2B |
| `X-Context-Business-Unit-Id` | For B2B shopping: the authorized native location ID returned by `/companies` |
| `X-Commerce-Cart-Session` | For cart and checkout requests: the opaque cart credential for this exact Store/locale/company, if present |

The server independently verifies the site token, reads that exact subject through the Auth Provider, and reads the customer represented by the Shopify token from Shopify. Creating the first association requires a verified site primary email that matches the Shopify customer email. Existing matching associations are validated by IDs without requiring email to remain unchanged or rechecking email verification. The server persists a unique site-user/Shopify-customer association in the same private identity records used by company administration. Later requests verify those IDs and reject rebinding, independently of email changes. No caller-supplied email, customer ID or auth user ID selects an account. Invalid, missing, revoked or mismatched authentication never falls back to a guest cart.

B2B membership is read fresh from Shopify. `/companies` works before a location is selected and can return an empty list. Shopping and checkout require an explicit authorized location. A stale or unauthorized selection is rejected, rather than selecting another company. Personal/company context headers cannot change the composition's buying mode. Store and currency derive from the configured locale mapping; a Store header cannot override them.

Each request has one buying context. The web storefront derives it from its current locale and authorized company selection. API clients supply locale and, for B2B, the selected company; the server derives Store and verifies company access. Catalog and company-list requests do not open or update a cart. Cart operations reconnect a refreshed Shopify token only when synchronization is pending.

The trusted ingress must overwrite the configured `SHOPIFY_BUYER_IP_HEADER` (Vercel uses `x-vercel-forwarded-for`). This request IP preserves customer authentication when checkout is opened on the phone. Do not populate it from a submitted customer field. Only the ingress IP and non-secret request metadata are passed to Shopify; the site's bearer token and opaque cart session are not forwarded.

## Endpoints

All paths below are relative to `/api/commerce`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/products?limit=20&categoryId=...` | Core product cards in the current buying context; limit 1–100 |
| GET | `/products/:slug` | Core product detail and variants, or `null` when absent |
| GET | `/orders?allStores=true` | Authorized personal or selected-company history |
| GET | `/orders/:id?storeKey=...` | Authorized Order detail |
| GET | `/companies` | Authorized company-location options; empty for B2C |
| GET | `/cart` | Current public cart state, or `null` before a cart exists |
| POST | `/cart/items` | Add `{ variantId, quantity }` using the exact opaque `variant.id` returned by Product Detail |
| PATCH | `/cart/items` | Set `{ lineItemId, quantity }` |
| DELETE | `/cart/items` | Remove `{ lineItemId }` |
| POST | `/checkout/start` | Recheck cart policies and return `{ checkoutUrl }` |
| GET | `/openapi.json` | Public schema for client generation |

Cart mutation responses contain Core's public cart and policy violations. Shopify's full native cart ID is a private credential and is never returned in the JSON body. The response `X-Commerce-Cart-Session` contains just the current cart credential, encrypted and bound to the shop, verified customer, site session, Store, locale and selected company. It does not accumulate a map of buying contexts. Retain the latest value after **both successful and failed cart/checkout responses**. Catalog, company-list and Order responses do not issue cart credentials.

When changing Store, locale or company, the client sends a credential it retained for that exact context, or omits the header to start without a cart. Reusing another context's credential is rejected with 409; authorization is verified independently. Clients that want to remember carts across company switches can retain those individual credentials locally. Serialize cart writes and retain responses in request order.

Treat the opaque session as a credential and keep it in secure application storage. It expires after seven days and is unusable under another site session or customer. This is not cross-device cart recovery, a shared employee cart, or synchronization with the web browser's cart. Do not send it in URLs. If the API rejects an expired session, explicitly discard that local cart session before starting a new one; do not silently discard it after an uncertain write.

An uncertain native cart write returns `CartWriteOutcomeUnknown`. Preserve the returned session and refresh `/cart` before deciding what to do next. Never blindly repeat an add after an uncertain result. A definite `CartMutationRejected` is distinct. Provider error payloads and tokens are not included in public failures. If the entire API response is lost during first cart creation, the client cannot recover a newly issued cart credential; this client-held persistence does not provide durable recovery for that case.

## Order history and detail

Order requests use the same verified site and Shopify customer tokens, with no cart credential required. The selected company must be an authorized Shopify location. B2B also requires a role that grants `company.orders.read` in the verified site's signed `app_roles` claim for that exact location ID. Configure the customer claim projection and refresh the token after changing roles. Auth Provider organizations are not required.

Runtime Admin credentials need `read_orders` (or `write_orders`) and protected Order data access. With these scopes, Shopify exposes the most recent sixty days and list responses include `historyLimitDays: 60`. Add `read_all_orders` for older history. The provider uses backend Admin reads after application authorization, allowing the selected company to share its Order pool under our domain permission policy. B2C remains limited to that linked Customer's personal Orders.

History requires exactly one of `allStores=true` or `storeKey=...`, independent of the locale-derived shopping Store. It retains recorded currencies, does not load or synchronize a cart and emits no cart credential. See [Core's HTTP contract](../../commerce-core/http/README.md) for filters, cursor handling, examples and errors. Guest email tokens cannot authorize this API. Order reads do not require the optional Order workflow.

## Checkout presentation and completion

Request a fresh URL when the buyer presses Checkout, then pass it to the released native Checkout Sheet Kit package for the app's platform (Shopify calls the product Checkout Kit). The same URL can open ordinary Shopify web checkout. The API does not accept payment details or create an order separately. Shopify's customer and company-location buyer identity stays on the cart.

Shopify documents the mobile architecture, PKCE authentication and lifecycle callbacks:

- [Mobile storefronts and backend-supplied checkout URLs](https://shopify.dev/docs/storefronts/mobile/about-mobile-storefronts)
- [Authenticated mobile checkout](https://shopify.dev/docs/storefronts/mobile/checkout-kit/authenticate-checkouts)
- [Headless B2B](https://shopify.dev/docs/storefronts/headless/bring-your-own-stack/b2b)
- [Checkout callbacks](https://shopify.dev/docs/storefronts/mobile/checkout-kit/monitor-checkout-lifecycle)
- [App return from offsite payments](https://shopify.dev/docs/storefronts/mobile/checkout-kit/offsite-payments)

Configure Universal Links/App Links when the payment provider leaves the app. A completed native callback updates presentation; it must not be trusted by the backend as payment authority. B2B terms may defer payment, and native review settings can produce draft orders. Order listing and detail are available through this API. Shopify order webhooks and custom post-purchase workflows belong to the optional Order workflow recipe. Native account/member-management endpoints remain separate.

## Verification

Source tests run the real Hydrogen clients against controlled Shopify HTTP responses, exercising B2C and B2B carts, company isolation, native catalog buyer context, token rotation, identity mismatch, revoked tokens, tampered session state and recovery after lost mutation responses. Composition checks exercise Clerk and WorkOS installation. No Shopify Plus sandbox or native app purchase has been executed. Verify configured federation, scopes, checkout behavior, company associations and payment/app return on real devices before relying on live checkout continuity.
