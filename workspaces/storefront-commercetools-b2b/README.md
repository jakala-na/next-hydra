# Commercetools B2B storefront

Exercises explicit B2B purchasing with application-managed checkout, Contentstack and Clerk. Company registration, approval and their API/Admin applications are included automatically. Optional commerce HTTP APIs are not selected.

From the canonical repository root:

```sh
pnpm --filter create-next-hydra compose storefront-commercetools-b2b
pnpm --filter create-next-hydra compose storefront-commercetools-b2b --check
pnpm --filter create-next-hydra workspace:check storefront-commercetools-b2b
```

Configure package-owned environment settings before starting the application. Composition does not provision provider services.
