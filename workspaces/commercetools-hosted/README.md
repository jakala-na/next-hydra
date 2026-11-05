# B2C storefront with Commercetools Checkout

This definition combines Drupal, WorkOS, Algolia and provider-owned Commercetools Complete Checkout. It covers Drupal-backed commerce and combined content/product search with B2C registration and accounts. Checkout and payment are hosted; the custom checkout, Stripe bridge and company administration are omitted.

From the canonical repository root:

```sh
pnpm --filter create-next-hydra compose commercetools-hosted
pnpm --filter create-next-hydra compose commercetools-hosted --check
pnpm --dir workspaces/commercetools-hosted dev
```

Configure Drupal, Auth, Algolia and Commercetools credentials before starting. Composer inputs are preserved for local Drupal recipe installation. Composition does not move an existing DDEV database or provision provider services. See [Checkout setup](../../packages/commerce-commercetools/checkout/README.md).
