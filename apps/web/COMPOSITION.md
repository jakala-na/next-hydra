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
| CMS + Commerce | `cms-contentstack-commerce` or `cms-drupal-commerce` connects the selected CMS to core Commerce through provider-local product-collection mapping and CMS recipe/schema integration |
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
| `commerce-registration-blended-web` | Selects both recipes, supplies links between the forms and selects customer signup for the header |

Both entry routes are materialized from `packages/commerce-core/registry/templates/registration-page.tsx.template`. Package-owned recipes bind package page/adapter exports to its `registration` slot. The company recipe supplies the existing submit action; the customer registration recipe supplies the selected authentication readers. The optional `alternative` slot supplies package-owned navigation. Fields, validation, actions and workflow coordination remain in their owning packages, except existing company application bindings retained by this change. There are no duplicate canonical route implementations under `app/`; use composition provenance to locate the template and its recipe bindings.

Customer registration coordination is also package-owned: `@repo/commerce-b2c/registration/programs` saves the Customer, then resolves its Customer-owned address-book context and saves the initial address. The feature-owned actions and procedures in `@repo/commerce-b2c/registration` and `@repo/commerce-b2c/customer-account` obtain trusted identity, map failures, persist the purchasing-context cookie after success and expose server actions. The application binds these adapters through `@repo/commerce-b2c/bindings`, using the same explicit runtime-alias mechanism as company purchasing and custom checkout. Registration uses the address-book request binding without initializing cart/checkout services.

The default Commercetools storefront assembly selects the blended recipe. Splitting these recipes does not by itself introduce a new public B2C-only storefront selector.

## Shared files

`registry/templates/layout.tsx.template` owns the shared header structure. Auth supplies account controls; Commerce supplies its provider, cart and business-unit controls; navigation search supplies search. The document frame, environment, proxy and Next configuration use the same module-reference mechanism. Account links receive Commerce destinations only with Commerce.

Templates describe structure; recipes use `meta.composition.slotBindings` to place ordinary TS/TSX module exports into their named slots. Customer output has ordinary filenames, imports and functions, no runtime registry and no continuing generation step. Composed files exist only in materialized workspaces, not as duplicate root source. Tests render all four committed definitions into fresh physical workspaces and check their physical output against the templates. Provider routes likewise live only at their canonical registry paths until materialization.

## Local workspaces

From the repository root:

```sh
pnpm --filter create-next-hydra compose cms-contentstack --copy-env

pnpm --filter create-next-hydra compose storefront-drupal --copy-env
pnpm --filter create-next-hydra compose --all
pnpm --filter create-next-hydra compose cms-contentstack --watch
pnpm --filter create-next-hydra compose cms-contentstack --explain 'apps/web/app/[locale]/layout.tsx'
pnpm --filter create-next-hydra compose storefront-contentstack
pnpm --dir workspaces/storefront-contentstack exec turbo run test
```

Each named definition has its own manifests, dependencies and lockfile. All application files are physical copies. Use `compose <name> --explain <workspace-relative-file>` to locate the canonical implementation or template, edit there, then refresh the workspace. Repeating the command safely refreshes it; unchanged dependency inputs do not trigger installation. `--copy-env` copies only missing env files without printing values. See [Named workspaces](../../workspaces/README.md) for definitions and local ports.

Before application tests or browser verification, require `compose <name> --check` to pass and verify that the server uses that workspace. `--diff` diagnoses local output edits against the last composition snapshot; it does not detect source changes that have not been copied yet. The [agent verification guidance](../../AGENTS.md#source-and-application-verification) distinguishes source tests, application tests and browser checks.

Run `pnpm dev` inside the output, or `pnpm --filter web dev` for web alone. When overriding the dev server's hostname, use `localhost`: binding explicitly to `127.0.0.1` can cause default-locale rewrites to cross origins and redirect back to themselves.

New files created in an ignored output are reported by `compose --check` and are never deleted or automatically adopted. Reconcile them into canonical source and registry ownership before discarding that output. Locally modified composed files block refresh until reconciled. `registry:sync` refreshes complete package inventories; app recipes such as `commerce-web` keep explicit ownership. Run registry checks, composition tests, and a fresh copied scaffold after changing ownership or templates.

## Blended purchasing accounts

The application selects the account UI from the resolved commerce principal. `/account` keeps the company account for company purchasing and supplies the B2C profile/address UI for B2C purchasing. `/register` remains company registration; `/register/personal` supplies customer account setup. Account controls link new shoppers to the customer registration path, with a company-registration link alongside it. Authentication identity and email are read server-side; form data cannot select a Customer or Business Unit. Applications bind Core's `CustomerProfiles` capability to the selected commerce provider and continue to choose providers at their composition roots.

Customer account presentation belongs to `@repo/commerce-b2c/customer-account`; the B2C purchasing extension belongs to `@repo/commerce-b2c/commerce-context/purchasing-context`. The combined recipe supplies the B2B selection and integration tests with a recipe-owned B2B test dependency; the B2C package has no dependency on company registration. The application supplies the company context resolver. The thin `/account` route validates locale, supplies authentication readers and binds the company account page to the customer account page's fallback slot. There is no separate runtime workflow for combining the two domains. Shared request/cookie capability types live in `@repo/actions/next-request`; the application retains its existing concrete Next request Layer.

The `commerce-commercetools-checkout` Add-on selects provider-owned Complete Checkout as a complete B2C alternative. Provider recipe templates replace the existing runtime/configuration/request bindings and account/checkout routes. They compose Commerce Core, B2C context, provider single-shipping carts, address book and the Checkout Sessions API. The provider owns the SDK UI, session Action and verified receipt. This assembly does not install `commerce-checkout`, its REST proxy, company administration or the Stripe bridge. The application's role remains explicit provider composition; no workflow implementation is added to the app.
