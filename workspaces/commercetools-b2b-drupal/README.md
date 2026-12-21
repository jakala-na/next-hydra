# Commercetools B2B storefront with Drupal

Exercises explicit B2B purchasing with application-managed checkout, Drupal, WorkOS and Algolia search. Company registration, approval and their API/Admin applications are included automatically. Includes the Storefront API with custom checkout, custom Order workflows with Connect proxy integration, and the Admin impersonation and fulfillment screens.

From the canonical repository root:

```sh
pnpm --filter create-next-hydra compose commercetools-b2b-drupal
pnpm --filter create-next-hydra compose commercetools-b2b-drupal --check
pnpm --dir workspaces/commercetools-b2b-drupal exec turbo run typecheck test
```

Configure package-owned environment settings before starting the application. Composition does not provision provider services.
