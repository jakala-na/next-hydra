# Connect proxy events

## Catalog cache invalidation

Every commercetools commerce recipe installs `POST /api/commerce/catalog-events`. Deploy a Connect Proxy `event` application to this destination before relying on public catalog caches. The receiver verifies the proxy's timestamped HMAC, sender, project and five-minute signature window, then checks the native notification against the normalized resource envelope. Accepted events expire Core cache tags and reread current platform state on the next request. This requires no Order workflow, customer session or bearer relay.

Use [`catalog-subscription.json`](catalog-subscription.json) as `SUBSCRIPTION_CONFIG`: Change Subscriptions cover product/category create/update/delete, inventory, standalone prices, product discounts/types, Store product selections/tailoring and channel configuration. This reads all native product changes, including publication changes. Broad dependencies expire broadly when the event does not identify a product. Events are safe to repeat and arrive out of order. Provider search/projection consistency still applies; cache expiry does not wait for a separate search index to finish updating. Product Search reads retain the `hours` cache profile so an early refill cannot preserve an old index result for weeks. Public refills also read Store/channel configuration directly, without the authenticated adapter’s local Store cache.

Deployment is supported by the official [Connect CLI](https://docs.commercetools.com/connect/cli). Register and publish the proxy repository as a private organization Connector (pin a reviewed repository tag/commit through your connector release process), then deploy using `commercetools connect deployment create`. Authenticate with `commercetools auth login`; consult the installed command's `--help` for your supported region. The proxy's existing postDeploy creates its Subscription and managed delivery infrastructure.

```sh
commercetools connect deployment create \
  --connector-key <published-proxy-connector-key> \
  --key catalog-events --type sandbox --region us-central1.gcp \
  --configuration event.API_ENDPOINT=https://store.example.com/api/commerce/catalog-events \
  --configuration event.SUBSCRIPTION_SUFFIX=catalog-events \
  --configuration event.CTP_REGION=us-central1.gcp
```

Supply the remaining required configuration using your deployment credential process: `event.SUBSCRIPTION_CONFIG` (the JSON file's contents) and secured `event.CTP_PROJECT_KEY`, `event.CTP_CLIENT_ID`, `event.CTP_CLIENT_SECRET`, `event.CTP_SCOPE`, `event.WEBHOOK_SECRET`. The proxy client needs only `manage_subscriptions:<projectKey>`; the proxy forwards notifications without reading catalog data. Set the same `WEBHOOK_SECRET` as `COMMERCETOOLS_WEBHOOK_SECRET` in the web runtime. This repository's CLI does not deploy the Connect application; the official CLI manages its lifecycle. Verify a signed product update reaches this endpoint after deployment.

If order events already use a proxy deployment, keep it and its order subscription configuration. Deploy a separate catalog receiver with a different `SUBSCRIPTION_SUFFIX` and deployment key; the proxy has one `API_ENDPOINT` per deployment. This avoids replacing the existing order destination. For deployment protection, configure the proxy's `ADDITIONAL_HEADERS` as described by its `connect.yaml`.

The commerce setup guide includes this step without requiring the optional order-event add-on. Shared remote cache storage is host configuration; see [Core cache policy](../../commerce-core/README.md#catalog-caching). Native catalog events intentionally leave the short Algolia result cache on its timed policy because connector ingestion finishes separately.

## Optional order event integration

The `commerce-commercetools-connect-proxy` add-on supplies the event-source adapter for [commercetools Connect Proxy](https://github.com/jakala-na/commercetools-connect-proxy). Commerce, checkout and order workflows remain independently selectable.

Combined with `commerce-order-workflow`, its internal integration recipe wraps the order receiver at `/api/commerce/order-events`. The receiver validates the proxy's HMAC over `<timestamp>.<raw body>`, checks the sender, five-minute timestamp window and configured project, then validates the original native Message in `data`. An order's native data determines recipients, shipment and payment state. Events durably resume the Order hook or start a run if none exists. The workflow rereads native state, then waits on its hook for the next change. Payment transaction events resolve the referencing Orders before resuming their hooks. No timer is needed.

Selecting the optional Connect add-on integrates order workflows when selected. The catalog endpoint is already installed by the commerce provider. Composition does not deploy or provision external resources.

## Deploy the optional proxy

Register/publish the proxy Connector from the linked repository in your commercetools Connect organization, then deploy its `event` application. Connect's postDeploy script provisions the Subscription and Connect-managed delivery infrastructure. Use the connector's exact configuration keys from [connect.yaml](https://github.com/jakala-na/commercetools-connect-proxy/blob/main/connect.yaml):

- Standard: `CTP_REGION`, `API_ENDPOINT`, `SUBSCRIPTION_SUFFIX`, `SUBSCRIPTION_CONFIG`.
- Secured: `CTP_PROJECT_KEY`, `CTP_CLIENT_ID`, `CTP_CLIENT_SECRET`, `CTP_SCOPE`, `WEBHOOK_SECRET`.

Set `API_ENDPOINT` to `https://<storefront>/api/commerce/order-events` for the order workflow. Set `COMMERCETOOLS_WEBHOOK_SECRET` in the web application to the same value as the proxy's secured `WEBHOOK_SECRET`. The ordinary bearer-relay secret is unnecessary for Connect deliveries. Keep a unique `SUBSCRIPTION_SUFFIX` per deployment in a project. Its client needs `manage_subscriptions:<projectKey>`; use a separate least-privilege client for the proxy rather than the storefront's runtime credentials.

Use this `SUBSCRIPTION_CONFIG` JSON:

```json
{
  "messages": [
    {
      "resourceTypeId": "order",
      "types": [
        "OrderCreated",
        "OrderImported",
        "OrderPaymentStateChanged",
        "OrderPaymentAdded",
        "OrderShipmentStateChanged",
        "OrderStateChanged",
        "OrderEditApplied",
        "DeliveryAdded",
        "DeliveryItemsUpdated",
        "ParcelAddedToDelivery",
        "ParcelItemsUpdated",
        "ParcelTrackingDataUpdated"
      ]
    },
    {
      "resourceTypeId": "payment",
      "types": ["PaymentTransactionAdded", "PaymentTransactionStateChanged"]
    }
  ],
  "changes": []
}
```

The proxy retries downstream 429, 5xx and network failures through its queue. Authentication or malformed-payload 4xx responses are acknowledged by the proxy, so verify a signed sandbox delivery after configuring the secret and endpoint. The timestamp is generated per forwarding attempt; delayed queue messages still receive a fresh signature.

Live Connector registration, deployment and delivery verification require your commercetools Connect project. Source checks use fixtures matching the proxy's actual envelope and signing algorithm.
