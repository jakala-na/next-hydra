# Web composition

One shared web application is maintained and materialized. CMS is required. Auth is optional. Commerce requires Auth and installs the selected Commerce packages; guest checkout is still a runtime journey, not a separate Auth-free installation.

The source checkout owns modules, templates and registry metadata. Named development workspaces exercise selections without changing that checkout. Both initial scaffolding and `compose` resolve the same implicit `app-web` registry item. There is no public app/profile selector and no separate content-only, site-shell, or catalog application.

## Ownership

| Owner | Installed source and recipes |
| --- | --- |
| Web | CMS routes, document/layout, environment and Next configuration templates |
| Auth provider | Provider implementation and sign-in routes; `auth-web` adds account controls, provider wrapper, proxy and keys |
| Commerce | `commerce-web` installs shared catalog, cart and account wiring; checkout and registration recipes own their routes |
| Commerce | `commerce-api` installs Checkout, Address Book and Registration; `commerce-admin` installs registration review |
| CMS + Commerce | `cms-contentstack-shopify`, `cms-contentstack-commercetools`, or `cms-drupal-commerce` installs the CMS product collection integration |
| Navigation search | Header search independent of Commerce |
| Workspace CLI | CMS administration plus Auth and Commerce commands when selected |

`commerce-web`, `commerce-api` and `commerce-admin` are composition recipes installed as registry dependencies of Commerce, not selectable portions of Commerce. API source is copied directly and needs no composition template.

Checkout remains ordinary source in `app/[locale]/checkout/page.tsx`, delegating to `@repo/commerce-checkout/checkout`. It is copied byte-for-byte into the selected workspace. It is never assembled from fragments.

## Registration recipes

Company and customer registration have separate schemas, forms and workflows. `@repo/company-registration` owns company access requests and approval; `@repo/commerce-b2c/registration` owns customer account setup. The application selects authentication and commerce Layers. Customer account adapters and actions are package-owned; existing company action bindings remain in the application.

| Recipe | Ownership |
| --- | --- |
| `commerce-registration-company-web` | `/register` bound directly to the package page, existing company actions and `/register/awaiting-approval` |
| `commerce-registration-personal-web` | `/register/personal` bound to the package-owned customer registration page |

Both entry routes are materialized from `packages/commerce-core/registry/templates/registration-page.template.tsx`. Package-owned recipes bind package page/adapter exports to its `registration` slot. The company recipe supplies the existing submit action; the customer registration recipe supplies the selected authentication readers. The optional `alternative` slot supplies package-owned navigation. Fields, validation, actions and workflow coordination remain in their owning packages, except existing company application bindings retained by this change. There are no duplicate canonical route implementations under `app/`; use composition provenance to locate the template and its recipe bindings.

Customer registration coordination is also package-owned: `@repo/commerce-b2c/registration/programs` saves the Customer, then resolves its Customer-owned address-book context and saves the initial address. The feature-owned actions and procedures in `@repo/commerce-b2c/registration` and `@repo/commerce-b2c/customer-account` obtain trusted identity, map failures, persist the purchasing-context cookie after success and expose server actions. The application binds these adapters through `@repo/commerce-b2c/bindings`, using the same explicit runtime-alias mechanism as company purchasing and custom checkout. Registration uses the address-book request binding without initializing cart/checkout services.

## Shared files

`registry/templates/layout.template.tsx` owns the shared header structure. Auth supplies account controls; Commerce supplies its provider, cart and business-unit controls; navigation search supplies search. The document frame, environment, proxy and Next configuration use the same module-reference mechanism. Account links receive Commerce destinations only with Commerce.

Templates describe structure; recipes use `meta.composition.slotBindings` to place ordinary TS/TSX module exports into their named slots. Customer output has ordinary filenames, imports and functions, no runtime registry and no continuing generation step. Composed files exist only in materialized workspaces, not as duplicate root source. Tests render the committed definitions into fresh physical workspaces and check their physical output against the templates. Provider routes likewise live only at their canonical registry paths until materialization.

## Local workspaces

From the repository root:

```sh
pnpm --filter create-next-hydra compose cms-contentstack --copy-env

pnpm --filter create-next-hydra compose commercetools-b2b-drupal --copy-env
pnpm --filter create-next-hydra compose --all
pnpm --filter create-next-hydra compose cms-contentstack --watch
pnpm --filter create-next-hydra compose cms-contentstack --explain 'apps/web/app/[locale]/layout.tsx'
pnpm --filter create-next-hydra compose commercetools-b2b
pnpm --dir workspaces/commercetools-b2b exec turbo run test
```

Each named definition has its own manifests, dependencies and lockfile. All application files are physical copies. Use `compose <name> --explain <workspace-relative-file>` to locate the canonical implementation or template, edit there, then refresh the workspace. Repeating the command safely refreshes it; unchanged dependency inputs do not trigger installation. `--copy-env` copies only missing env files without printing values. See [Named workspaces](../../workspaces/README.md) for definitions and local ports.

Before application tests or browser verification, require `compose <name> --check` to pass and verify that the server uses that workspace. `--diff` diagnoses local output edits against the last composition snapshot; it does not detect source changes that have not been copied yet. The [agent verification guidance](../../AGENTS.md#source-and-application-verification) distinguishes source tests, application tests and browser checks.

Run `pnpm dev` inside the output, or `pnpm --filter web dev` for web alone. When overriding the dev server's hostname, use `localhost`: binding explicitly to `127.0.0.1` can cause default-locale rewrites to cross origins and redirect back to themselves.

New files created in an ignored output are reported by `compose --check` and are never deleted or automatically adopted. Reconcile them into canonical source and registry ownership before discarding that output. Locally modified composed files block refresh until reconciled. `registry:sync` refreshes complete package inventories; app recipes such as `commerce-web` keep explicit ownership. Run registry checks, composition tests, and a fresh copied scaffold after changing ownership or templates.

## Purchasing accounts

The `commerce.purchasing` choice selects personal account pages and registration for B2C or company accounts and approvals for B2B. Each storefront installs the corresponding purchasing context.

The `commerce.checkout=hosted` choice on commercetools selects provider-owned Complete Checkout as a complete B2C alternative. Provider recipe templates replace the existing runtime/configuration/request bindings and account/checkout routes. They compose Commerce Core, B2C context, provider single-shipping carts, address book and the Checkout Sessions API. The provider owns the SDK UI, session Action and verified receipt. This assembly does not install `commerce-checkout`, its REST proxy, company administration or the Stripe bridge. The application's role remains explicit provider composition; no workflow implementation is added to the app.
