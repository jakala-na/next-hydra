# Commercetools B2C storefront

Exercises explicit B2C purchasing with application-managed checkout, Contentstack, Clerk and Algolia search. Includes the Storefront API with custom checkout, custom Order workflows with Connect proxy integration, and the Admin impersonation and fulfillment screens. Company registration and approval are not part of this buying flavor.

From the canonical repository root:

```sh
pnpm --filter create-next-hydra compose commercetools-b2c
pnpm --filter create-next-hydra compose commercetools-b2c --check
pnpm --dir workspaces/commercetools-b2c exec turbo run typecheck test
```

Configure package-owned environment settings before starting the application. Composition does not provision provider services.
