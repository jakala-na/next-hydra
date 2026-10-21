# B2C storefront with Commercetools Checkout

This definition selects Contentstack, WorkOS and provider-owned Commercetools Complete Checkout. It installs B2C registration and accounts without the custom checkout API, Stripe bridge or company administration.

Refresh with `pnpm --filter create-next-hydra compose storefront-commercetools-checkout --offline`; verify freshness with the same command and `--check`. Configure the provider credentials and Checkout Application described in [the provider guide](../../packages/commerce-commercetools/checkout/README.md) before running a live purchase.
