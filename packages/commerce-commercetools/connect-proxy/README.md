# Optional Connect proxy

The `commerce-commercetools-connect-proxy` add-on supplies the event-source adapter for [commercetools Connect Proxy](https://github.com/jakala-na/commercetools-connect-proxy). Commerce, checkout and order workflows remain independently selectable.

Combined with `commerce-order-workflow`, its internal integration recipe wraps the order receiver at `/api/commerce/order-events`. The receiver validates the proxy's HMAC over `<timestamp>.<raw body>`, checks the sender, five-minute timestamp window and configured project, then validates the original native Message in `data`. An order's native data determines recipients, shipment and payment state. Events durably resume the Order hook or start a run if none exists. The workflow rereads native state, then waits on its hook for the next change. Payment transaction events resolve the referencing Orders before resuming their hooks. No timer is needed.

Selecting Connect without an order workflow installs its adapter and setup guide. A consuming feature recipe or your existing external API supplies the destination endpoint. Composition does not deploy or provision external resources.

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
