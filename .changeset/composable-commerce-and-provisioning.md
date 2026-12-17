---
"create-next-hydra": minor
---

Compose commerce from explicit choices and provision more of the stack from the generated CLI.

- **Commerce choices:** pick purchasing and checkout with `--recipe <group>=<choice>`, for example `--recipe commerce.purchasing=b2b --recipe commerce.checkout=hosted`. Shopify is now a Commerce provider, and commercetools adds B2C purchasing, hosted checkout and a Merchant Center app.
- **Discovery and previews:** `catalog` (with `--details`) lists providers, add-ons and recipe choices. `--dry-run --json` previews a creation without writing files, `--no-install` skips dependency installation, and `--json-errors` returns structured errors with recovery steps.
- **Setup guide:** creation prints ordered setup steps and saves them to `setup-steps.json`; `setup <dir>` (with `--json`) shows them again.
- **Provisioning commands** in the generated `cli` app:
  - `cms data` (`model`, `init`, `schema`, `validate`, `setup`) imports content from JSON. With the `commerce-data` add-on, `commerce data` (`schema`, `setup`) imports catalog and customer data.
  - `auth claims provision` and `payments provision`.
  - commercetools: `commerce connect deploy`, `commerce company-identities sync` and `commerce cleanup`.
  - Shopify: `commerce webhooks provision`, `commerce customer-accounts` and `commerce redirect-theme prepare`.
- **Optional add-ons:** Storybook, the email preview, and `commerce-data`, which adds the demo catalogs and the `commerce data` commands. Leave `commerce-data` out when the project brings its own catalog. Generated applications include lint tooling and pass their own `pnpm lint`.
- **Plain questions:** the interactive prompts use short labels, and recipe choices are asked as questions.
- **Private registries:** registry settings in `components.json` or `package.json` are read from the folder where the command runs.
- **Removed:** the `add` command (and its `--overwrite` flag). Choose add-ons when creating a project.
