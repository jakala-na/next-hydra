# Shopify B2B

This workspace combines Shopify B2B with Contentstack and Clerk. It includes hosted checkout, company purchasing, registration/approval, Algolia Product/Content search, shopping lists, commerce HTTP APIs, Order workflows, Admin and customer impersonation. Fulfillment uses Shopify's native UI.

```sh
pnpm --filter create-next-hydra compose shopify-b2b
pnpm --filter create-next-hydra compose shopify-b2b --check
pnpm --dir workspaces/shopify-b2b dev
```

The Portless hostname is `web.shopify-b2b.localhost`, with a Git worktree prefix when applicable. Register authentication callbacks against this host or the public tunnel you use for Shopify.

Composition installs code; it does not provision external services or credentials. Follow the [Shopify B2B setup guide](../../packages/commerce-shopify/README.md#company-purchasing-and-b2b-markets) for Plus company purchasing and customer account configuration. Follow [Shopify search setup](../../packages/search-algolia/connector/shopify/README.md) to configure the Algolia Shopify app and run `search provision` with a private env file. The managed Algolia source requires publication to Online Store; the storefront requires Headless publication too. Supply Contentstack and generated runtime Search credentials before starting the apps.

Use [Shopify B2C](../shopify-b2c/README.md) for individual customer purchasing.
