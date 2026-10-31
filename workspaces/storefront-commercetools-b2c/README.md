# Commercetools B2C storefront

Exercises explicit B2C purchasing with application-managed checkout, Contentstack and Clerk. Company registration, approval, Admin and optional HTTP APIs are not selected.

From the canonical repository root:

```sh
pnpm --filter create-next-hydra compose storefront-commercetools-b2c
pnpm --filter create-next-hydra compose storefront-commercetools-b2c --check
pnpm --filter create-next-hydra workspace:check storefront-commercetools-b2c
```

Configure package-owned environment settings before starting the application. Composition does not provision provider services.
