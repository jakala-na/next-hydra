# Shopify B2C

This workspace combines Shopify B2C with Contentstack and Clerk. It includes hosted checkout, Shopify customer accounts, Algolia Product/Content search, shopping lists, the Storefront API, Order workflows, Admin and customer impersonation. Fulfillment uses Shopify's native UI.

```sh
pnpm --filter create-next-hydra compose shopify-b2c
pnpm --filter create-next-hydra compose shopify-b2c --check
pnpm --dir workspaces/shopify-b2c dev
```

The Portless hostname is `web.shopify-b2c.localhost`, with a Git worktree prefix when applicable. Register authentication callbacks against this host or the public tunnel you use for Shopify.

Composition installs code; it does not provision external services or credentials. Follow the [Shopify setup guide](../../packages/commerce-shopify/README.md) for Shopify, Clerk and Customer Account client settings. Follow [Shopify search setup](../../packages/search-algolia/connector/shopify/README.md) to configure the Algolia Shopify app and run `search provision` with a private env file. The managed Algolia source requires publication to Online Store; the storefront requires Headless publication too. Supply Contentstack and generated runtime Search credentials before starting the apps.

Use [Shopify B2B](../shopify-b2b/README.md) for company purchasing and registration/approval.
