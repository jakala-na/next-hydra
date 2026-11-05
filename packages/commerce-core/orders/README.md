# Custom order workflows

The `commerce-order-workflow` add-on is an explicit opt-in for application-owned order logic with either commerce provider and either buying flavor. It installs the selected provider's Workflow SDK implementation, a provider-owned event receiver, and Resend order emails. All implementation stays in packages; the application receives one route handler and the Workflow Next.js wrapper. Registration and the Admin application are independent of this recipe.

Shopify's standard order handling uses its native notifications, payment and fulfillment state, and configured automatic archiving. Leave this add-on unselected when using that behavior. Checkout and order listing/detail work independently. Without the add-on, composition omits the workflow runtime, event endpoint, workflow checkpoints and order-email implementation. Select it when the application needs custom order processing, such as coordinating an external system. The included implementation sends confirmation and shipped emails and archives paid, fulfilled orders; customize that behavior for the project's requirements and coordinate native notifications before enabling it.

The lifecycle is `processing → awaitingFulfillment → awaitingPayment → completed`. A paid order can skip `awaitingPayment`. Cancellation ends the workflow without closing the native order or sending a shipped notice. Orders without attribution to a configured Store are ignored. Shipment and payment are separate facts; B2B payment terms leave the workflow waiting after shipping until payment is recorded.

The provider’s `"use workflow"` function registers an Order hook before its first Effect-backed SDK step. It returns on completion or cancellation. While the Order needs more work, the workflow waits for shipment, payment and cancellation events on its hook. Events received while a step is executing are queued. The step rereads current native state on the initial run and each wakeup. Concurrent starts contend for the same SDK hook token before any business effect. Delivery failures return a retryable HTTP response.

Persistent, versioned checkpoints prevent repeat confirmation/shipped notices after completion, failure or restart. Email content is saved before sending, and its stable idempotency key is passed through EmailProvider to Resend. Pending delivery older than 23 hours stops for reconciliation before Resend's 24-hour deduplication window expires.

An order confirmation is sent after creation. One shipped notice is sent once the provider records the whole order fulfilled/shipped; partial shipments keep it waiting. Tracking comes from the recorded order. Email goes to the order's recorded recipient, without looking up a current customer or catalog. Missing recipients are logged as skipped. Subjects and body copy currently use English; amounts use the recorded locale and currency.

Personal Order emails include an [email-authorized detail link](email-access.md) that requires no sign-in. Set `COMMERCE_ORDER_ACCESS_SECRET` and `NEXT_PUBLIC_WEB_URL` before enabling those emails. The exact URL is saved with the pending notice before delivery; company notices do not issue guest links.

## Execution records and diagnostics

The Order owns its workflow data: the SDK `runId`, the SDK's `startedAt`, the last `updatedAt`, execution `status`, and notification checkpoints. Commercetools stores the typed JSON checkpoint in `orderCustomFields.orderWorkflow`, preserving existing checkout fields. Shopify stores it in the Order's private `$app:commerce.order_workflow` JSON metafield. Read it through `OrderLifecycleRecords.get(orderId)`. The owning Order supplies its identity; execution metadata does not repeat it. There is no separate lifecycle collection or application-generated storage key.

Execution status is `running` during a step and `waiting` while awaiting a durable SDK hook event. Terminal statuses are `completed`, `cancelled`, `ignored`, and `failed`. A failed attempt records `lastFailure` with operation, reason, message, step ID, attempt number and timestamp; safe native status/code metadata is retained when available. A later successful attempt can leave that diagnostic visible while execution returns to `waiting`. A newer SDK run replaces the previous run's execution metadata while preserving email checkpoints.

Only the workflow's catch path, after SDK step retries are exhausted or a fatal failure occurs, invokes the failure-recording SDK step. That step uses a storage-only Effect runtime so email configuration cannot prevent it from recording a failure. An older run cannot overwrite a newer run's status. Logs carry provider, Order ID, SDK run ID, step ID and attempt number; request headers, response bodies and rejected customer data are excluded from persisted diagnostics. If failure persistence also fails after its SDK retries, the workflow logs that fact with its Order/run IDs and rethrows the original workflow error.

## Runtime configuration

Set `RESEND_TOKEN` and a verified `RESEND_FROM` in the workflow host: API for commercetools, web for Shopify. The selected provider also needs privileged Order credentials. No live email or native order state is changed during composition.

### Shopify

The following configuration applies only when the custom workflow add-on is selected.

Set `SHOPIFY_ORDER_WEBHOOK_SECRET` to the signing app's client secret and `SHOPIFY_STORE_DOMAIN` to the matching shop. Configure that app's HTTPS webhook subscriptions to `/api/commerce/order-events` for `orders/create`, `orders/paid`, `orders/fulfilled`, `orders/partially_fulfilled`, `orders/cancelled`, `fulfillments/create` and `fulfillments/update`. Every accepted event resumes the Order hook, or starts a run if none exists. Do not subscribe `orders/updated` for this workflow: checkpoint metafield writes would cause unnecessary wakeups. The receiver checks raw-body HMAC, shop domain and topic. Order topics identify the Order by `admin_graphql_api_id`; fulfillment topics use their owning `order_id`. All state and recipients are reread through the Admin API.

Admin access needs `write_orders`, `read_all_orders` for long-running payment terms, protected customer-data approval for email and purchased details, and Order metafield access. Run project/catalog provisioning first so Store attribution copies from Cart to Order. Coordinate native Shopify confirmation/shipping notifications with these application emails to avoid duplicate customer messages. The recipe does not modify Shopify notification settings.

Closing uses `orderClose` after rereading fulfillment and payment. Shopify remains authoritative for its native lifecycle and any subsequent order edits.

### Commercetools

Commercetools hosts the workflow in the API application, independently of company registration. Its order/payment consumer joins the independent `/webhooks/commercetools` API receiver. The optional `commerce-commercetools-connect-proxy` add-on deploys a hosted sender; consumer installation does not depend on it. Follow [Connect proxy setup](../../commerce-commercetools/connect-proxy/README.md) when selected.

The repository supplies no other queue relay. If you supply your own queue consumer and HTTP forwarder, set `COMMERCETOOLS_ORDER_EVENTS_SECRET` to its strong shared secret. Configure a native Subscription in `Platform` format with your queue destination and the Order/Payment Message types listed in [Connect proxy setup](../../commerce-commercetools/connect-proxy/README.md). Its consumer forwards native Message deliveries unchanged to the API application’s `/api/commerce/order-events` receiver with `Authorization: Bearer <secret>`. The receiver checks the configured project and Order/Payment resource type, acknowledges native Subscription probes, and accepts documented payload-truncation metadata for large orders without needing the message body. This is a queue relay endpoint; commercetools Subscriptions do not deliver directly to arbitrary HTTP endpoints. Queue/cloud infrastructure is deployment-owned.

Run `commerce migrate` after selecting the workflow recipe to add the optional `orderWorkflow` String field to the existing Order Custom Type. The runtime needs `view_orders`, `manage_orders` and `view_payments` for Order and Payment operations; the existing provisioning scope set includes these. Workflow persistence uses native Order versions and checks for concurrent changes to workflow fields, while preserving unrelated Order updates.

`OrderCreated` is the only event that can start the workflow. Order updates wake the existing hook. Payment transaction events query Orders referencing the Payment and wake their hooks. If a hook is missing, the receiver acknowledges the update when the Order checkpoint records a completed, cancelled or ignored stage. Otherwise it returns HTTP 503 and the relay retries. Replay the creation event to recover a failed run.

The provider read reconciles the checkout's linked Card Payment into native `paymentState: Paid` when successful charges minus refunds exactly cover the Order's total in its currency. Authorizations, partial/failed captures and Net Terms credit commitments do not prove collected funds. Net Terms orders still require an explicit native Paid state when funds are collected. Closing changes native `orderState` to `Complete` using a freshly read version, after shipment and settlement are verified. Custom state labels and B2B role labels do not decide completion. Inventory reservation, capture, invoicing and fulfillment execution remain their respective providers' responsibilities.

## Verification

Source tests exercise Effect lifecycle transitions, persisted notices, provider read/close behavior and event authentication. Maintainer composition tests cover both providers and buying flavors with and without the add-on. Live webhook delivery, durable SDK waiting and actual email delivery require deployed credentials and a sandbox order.

References: [Workflow hooks](https://workflow-sdk.dev/docs/foundations/hooks), [Resend idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys), [commercetools Subscription payloads](https://docs.commercetools.com/api/projects/subscriptions#messagedeliverypayload), [Shopify orderClose](https://shopify.dev/docs/api/admin-graphql/latest/mutations/orderClose).
