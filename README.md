# next-hydra

TypeScript monorepo template for building production-grade, composable digital commerce and CMS solutions.

## Synopsis

`next-hydra` is a composable commerce monorepo template that embeds best practices required to deliver an enterprise digital commerce solution using multiple composable providers (Commerce, CMS, Auth, Security, Email, Intl, etc) and orchestrating them together to deliver the multiple experience (website, API and backoffice integrations) It is built for one full-stack team (and their coding agents) to ship features across package boundaries using Next.js primitives and end-to-end type safety.

## Why It Exists

Great open-source starter templates that cross provider and domain boundaries are rare or hard to find. Most commerce accelerators are either provider-owned or agency-owned, closed-source, and tend to either go deep on the provider stack, or go broad with minimal integration. `next-hydra` aims to be an open-source reference architecture for composable architecture that demonstrates the beauty of composing multiple providers, all while keeping a full-stack developer experience only available in monolithic providers

## Core Principles

- Next.js full-stack focus: Web and API composition with one technology stack.
- End-to-end type-safety with Typescript and GraphQL data access layer for CMS and Commerce, with `gql.tada` for query type inference.
- Domain-driven composition: domain concepts live in packages, app layer stays thin wrapper
- Swappable components: adapters should be replaceable without rewriting feature orchestration.

## Batteries Included

### Business Domains

Business domains are packages that model core product capabilities and workflows.

- `@repo/cms`: the stable CMS dependency name selected by the consuming app.
- `@repo/cms-contentful`: Contentful GraphQL, app-based provisioning and Live Preview.
- [`@repo/cms-payload`](packages/cms-payload/README.md): Embedded editor, PostgreSQL, Local API, live preview and optional Algolia indexing.
- `@repo/cms-contentstack`: Contentstack GraphQL client, content block rendering, draft mode routes, and live preview wiring.
- `@repo/cms-drupal`: Drupal OAuth, authenticated GraphQL transport, schema generation, and draft preview integration scaffold.
- `@repo/commerce-core`: provider-neutral schemas and capabilities, shared catalog/cart UI, shopping programs and Next.js bindings.
- `@repo/commerce-b2b` and `@repo/commerce-b2c`: optional company and personal buying contexts.
- `@repo/commerce-checkout`: complete application-managed checkout.
- `@repo/commerce-provider`: the selected Commerce implementation used by applications.
- `@repo/auth`: the selected Auth implementation used by applications.
- `@repo/auth-workos`: WorkOS auth routes, provider, middleware proxy, and server helpers.
- `@repo/auth-clerk`: Clerk auth adapter package (available for swap-in/experiments).

### Shared Platform Capabilities

Shared platform capabilities are reusable concerns that support multiple domains and apps.

- `@repo/design-system`: shared UI components and commerce UI primitives, validated in Storybook.
- `@repo/i18n`: locale routing with `next-intl` and region-driven locale config.
- `@repo/analytics`: PostHog + optional Google Analytics + Vercel Analytics.
- `@repo/observability`: Sentry capture and Logtail-powered logging wrappers.
- `@repo/feature-flags`: feature flag helpers with PostHog-based user targeting + Vercel Toolbar support.
- `@repo/security`: Arcjet protections and Nosecone security headers integration.
- `@repo/rate-limit`: Upstash Redis ratelimit wrapper with sensible defaults.
- `@repo/seo`: canonical and language links, the sitemap, `robots.txt`, and typed JSON-LD.
- `@repo/email`: Resend + React Email setup for transactional email workflows.
- `@repo/commerce-data`: demo catalogs and the `commerce data` import commands. Composition installs it, with each provider's import code, through the optional `commerce-data` add-on.
- `@repo/testing`: shared testing utilities with Vitest in the workspace.

### App surfaces

- `apps/web`: composable storefront app (CMS + Commerce + Auth + i18n + flags + security).
- `apps/api`: Next.js API app for backend-oriented routes and health checks.
- `apps/email`: local preview/build workflow for email templates. Composition installs it with the optional `email-preview` add-on, which requires the `email` package item.
- `apps/storybook`: design system and UI component playground. Composition installs it with the optional `storybook` add-on.
- `apps/docs`: Fumadocs-powered documentation app.
- `apps/drupal`: Drupal 11 backend with landing-page, Paragraph, native-menu, preview, and GraphQL Compose configuration.

## Provider Strategy (Current vs Next)

The README calls this out explicitly because swappability is a core product promise in the marketing context.

| Domain | Shipped in repo today | Also present | Worth prioritizing next |
| --- | --- | --- | --- |
| Commerce | commercetools or Shopify | - | Medusa, BigCommerce/Saleor adapters |
| CMS | Contentful, Contentstack, Drupal or Payload through the `@repo/cms` alias | [Shared content imports](packages/cms-core/README.md) and provider recipes | Sanity, Hygraph adapters |
| Auth | WorkOS (wired in `apps/web`) | Clerk package adapter | Better Auth, Auth0/Okta adapters |
| Email | Resend | - | Postmark/SES adapters |
| Analytics/Observability | PostHog, GA, Vercel Analytics, Sentry, Logtail | - | Segment and OpenTelemetry-first adapter path |

Notes:

- “Worth prioritizing next” means roadmap candidates, not current support.
- First release focuses on one production provider path per major domain, then expands adapters incrementally.

## Monorepo Layout

```text
apps/
  web         Next.js storefront + orchestration layer
  api         Next.js API app
  email       React Email preview/build app
  storybook   Design system development surface
  docs        Product/documentation app
  drupal      Drupal 11 CMS backend
packages/
  cms-*, commerce-*, auth-*, analytics, observability, feature-flags,
  security, rate-limit, i18n, seo, email, design-system, testing
```

## Getting Started

Use Node.js 24 and pnpm 12.16.1, as pinned in `.node-version` and `package.json`. CI and composed workspaces use the same pnpm version.

For TypeScript inference and GraphQL fragment navigation, see [Editor setup for Zed, Cursor and VS Code](docs/development/editor-setup.md).

```bash
pnpm install
pnpm exec portless trust
pnpm --filter create-next-hydra compose commercetools-b2b --copy-env
pnpm --dir workspaces/commercetools-b2b dev
```

The checkout is canonical source, not a preassembled storefront. **Compose** reads a named workspace's `next-hydra.json`, selects its packages and recipes, and materializes a runnable application in that workspace's folder. Rerunning it safely refreshes the output; all application files are physical copies, with the same imports and aliases used in scaffolded projects. Use `--explain` to find canonical sources and `--diff` to inspect workspace-local changes.

The commands above are for local development; `--copy-env` copies only missing local env files. Nine committed definitions cover minimal CMS, content search, Shopify and Commercetools B2C/B2B, hosted/custom checkout, and Merchant Center administration. Compose the definition you want, then use its ordinary application commands. See [Named workspaces](workspaces/README.md) for template refresh and committed settings, and [Vercel Git deployments](workspaces/README.md#vercel-git-deployments) for hosted installation and selected-app builds.

Root `pnpm test` runs package/provider suites and composition checks from source, and common application tests once in `commercetools-b2b` (WorkOS, Contentstack, commercetools). Root `pnpm typecheck` and `pnpm build` check and build the composition CLI. Run application tasks inside a composed workspace, just as in a scaffolded project. Local HTTP applications use stable Portless origins and worktree-aware routing; see [Portless local development](docs/development/portless.md) for certificate setup and local routing.
