# Shopify with Algolia

This named composition combines Contentstack, Clerk, Shopify customer accounts and Algolia Product/Content search. It exercises the package-owned Shopify indexing recipe independently of the existing `storefront-shopify-clerk` live demo.

Private credentials are not copied into this workspace automatically. Follow [Shopify search setup](../../packages/search-algolia/connector/shopify/README.md) to connect the Algolia Shopify app and provide the bootstrap env file. Product publication to both Online Store and Headless is required by the managed source.

```sh
pnpm --filter create-next-hydra compose storefront-shopify-algolia
pnpm --filter create-next-hydra compose storefront-shopify-algolia --check
```

From this workspace, run the documented `search provision` command using the private env-file path you configured. Load its generated runtime Search credentials, the selected CMS credentials and the Shopify/Clerk storefront credentials before starting the web app. The expected Portless hostname is `web.storefront-shopify-algolia.localhost`, possibly with a Git worktree prefix.

To enable the same integration in the existing ngrok demo after credentials are available, add `"search": "algolia"` to `storefront-shopify-clerk/next-hydra.json`, remove `app-web-navigation-search` from its add-ons, and refresh that workspace. Its authenticated checkout and commerce API selections remain the same.

The first slice searches public market products/prices for B2C and B2B. Company-specific search pricing is deferred; Product Detail, Cart and Checkout use native buyer context.
