# Connect proxy deployment

The receiver is installed independently by the [webhook recipe](../webhooks/README.md). This optional recipe deploys a hosted sender; it does not own or select the event consumers. Any trusted sender implementing the documented webhook protocol can use that receiver.

## Deploy with the application CLI

If using Connect, register and publish [the proxy Connector](https://github.com/jakala-na/commercetools-connect-proxy) once using the official [Connect CLI](https://docs.commercetools.com/connect/cli). Pin a reviewed release tag and record its published key and numeric version. The application CLI deploys that exact version into the configured Project; it does not publish source or upgrade implicitly.

Run from a composed commercetools workspace:

```sh
pnpm --filter cli cli --env-file "$PWD/.env.bootstrap.local" commerce connect deploy \
  --connector-key <published-proxy-key> --connector-version <published-version> \
  --deployment-key commerce-events \
  --endpoint https://api.example.com/webhooks/commercetools \
  --output "$PWD/.env.connect.local" --dry-run
```

`--env-file` is read-only input. `--output` is the private dotenv provisioning result, including the generated dedicated proxy credentials and receiver signing secret. There is no separate credentials-file flag. Keep the output out of version control; subsequent runs reuse it without overwriting unrelated files or rotating credentials. Do not load the entire provisioning output into runtime applications.

Remove `--dry-run` to apply; add `--yes` to skip confirmation. The command creates a dedicated API Client with only `manage_subscriptions:<projectKey>`, saves it with mode `0600` before submitting the deployment, waits for `Deployed`, then reads and verifies the actual native Subscription. A lost create response can be resumed with the same command and output file. Existing deployments or API Clients are never adopted by name without the saved credentials. Failed or changed deployments require explicit `--redeploy`; a different Connector version, region or deployment type requires a new deployment key.

The default type is `sandbox`; use `--type production` for production. `--timeout` bounds polling in seconds (default 900, maximum 3600). A timeout leaves the deployment running. `--endpoint` is the full public HTTPS API receiver URL, including its path; the CLI does not infer a storefront origin or append a route.

The management input uses `CTP_PROJECT_KEY`, `CTP_CLIENT_ID`, `CTP_CLIENT_SECRET`, `CTP_AUTH_URL`, `CTP_API_URL`, and `CTP_SCOPES`. It needs `manage_connectors_deployments:<projectKey>` (or `manage_project:<projectKey>`), plus `manage_api_clients:<projectKey>` to create the dedicated client initially. API/auth hosts must match the region derived from `CTP_API_URL`. No organization credential is needed for project deployment. Project provisioning revokes its bootstrap client, so use a still-valid management client here. Bootstrap credentials are never deployed.

## Delivery verification

The proxy's `event` application uses standard configuration `CTP_REGION`, `API_ENDPOINT`, `SUBSCRIPTION_SUFFIX`, `SUBSCRIPTION_CONFIG`, and secured `CTP_PROJECT_KEY`, `CTP_CLIENT_ID`, `CTP_CLIENT_SECRET`, `CTP_SCOPE`, `WEBHOOK_SECRET`. The deployment key becomes the unique Subscription suffix. The CLI composes `SUBSCRIPTION_CONFIG` from the installed features; there is no catalog-versus-orders flag.

The proxy retries downstream network failures, 429 and 5xx responses. Authentication and malformed-payload 4xx responses are acknowledged, so verify a signed sandbox delivery after setting the runtime variables. Additional proxy headers for deployment protection require configuration through the Connector's `ADDITIONAL_HEADERS` support.

A successful deployment and Subscription check proves provisioning, not delivery. Update a sandbox product and verify a fresh storefront result; if order workflows are installed, place/update a sandbox Order and verify the API-hosted workflow. No live deployment or delivery is exercised by source tests.
