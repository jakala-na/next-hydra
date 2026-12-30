# Payload brand composition

An opt-in proof of composition using Payload's official multi-tenant plugin, PostgreSQL and the embedded editor. Ordinary Payload installations keep their original schema, routes and dependencies. Brand is an editorial content boundary, independent of any commerce organization.

Choose the Payload provider and opt into brand isolation during workspace composition. The recipe supplies a configuration plugin, request scope, routing proxy, preview path, editor import map and tenant import binding through the base provider's extension slots. It is not a separate CMS provider or a runtime environment toggle.

From the composed application root:

```sh
pnpm --dir apps/cli cli cms provision --local --port 5468 --url http://localhost:3058
pnpm --dir apps/web build
pnpm --dir apps/web start --port 3058
```

Provisioning creates a separate Docker PostgreSQL database and private environment files, runs the selected schema migration, and imports Atlas and Boreal through the shared Payload importer. Credentials remain in the base provider's private `.cache/editorial.env` file. Use a fresh database, empty media storage and new import state. If installation fails, repair the destination explicitly or recreate it.

The add-on creates brands and routes. The shared importer scopes source keys, media, settings and migration state to each brand. Provisioning accepts `--directory` for custom files, using the same input for both sites. Only the bundled starter supplies brand-specific navigation, announcements and hero content. To customize one site, copy the common starter, edit those fields and reuse the original state directory.

```sh
pnpm --dir apps/cli cli cms data init --directory "$PWD/content"
pnpm --dir apps/cli cli cms data validate --directory "$PWD/content"
pnpm --dir apps/cli cli cms data setup --brand atlas --directory "$PWD/content" --plan
pnpm --dir apps/cli cli cms data setup --brand atlas --directory "$PWD/content" --revalidate
```

Omit `--revalidate` when Web is offline. Use the same private environment file and `--state-directory` for hosted updates.

## Routing and content

Administrators create Brands and Brand Routes. Each route assigns one exact lowercase hostname and an optional path prefix to a brand. The longest matching prefix wins on a path-segment boundary. Seeded examples are `localhost/atlas`, `localhost/boreal`, `atlas.localhost/` and `boreal.example.test/`. Local aliases demonstrate subdomain and domain resolution; DNS, certificates and hosting-domain registration remain deployment configuration.

The proxy strips client-provided brand headers and derives scope from the Host header and route table. It does not trust `x-forwarded-host`. Unknown public routes fail closed. Native editorial APIs remain available on the central editor origin to authenticated editors; anonymous requests need a resolved brand. All public Local API content reads use `overrideAccess: false`, an explicit tenant constraint, and the trusted request context. Route-table reads are the sole public-routing access bypass.

Pages, articles, media and site settings receive a tenant relationship. Page slugs and settings names are unique within a brand. Relationships to images and featured articles, including rich-text document references, must stay within the same brand. Navigation, announcements, article links and local media URLs receive the current route prefix. Author internal links as brand-relative paths such as `/resources`; external absolute URLs remain absolute.

If an article moves to a different brand, Featured Articles shows “Unavailable article” for the stale selection. Remove or replace it before saving. Public pages omit missing and out-of-brand references.

Request headers are resolved outside Cache Components. The serializable scope, including brand ID and path prefix, is an argument to cached reads. Draft reads authenticate the editor and bypass the published cache. The base provider uses `payload-cache` to invalidate public reads by query and document. Collection-wide tags can refresh multiple brands. The cache key and Payload access rules keep the results separate.

Local brand media renders directly from its scoped URL. Next's internal image optimizer drops request headers, which would remove the routing host and editorial cookie. Public cloud assets can still use optimization. Rich-text links and uploads follow the same scope as page images and article links.

## Editorial access and preview

Administrators manage brands, route records and user memberships. Assigned editors can work only on content belonging to their brands. Payload's native tenant selector limits editorial lists and relationship pickers. Server checks also protect writes, drafts, autosave and versions; UI filters alone are insufficient.

The editor stays at the configured `PAYLOAD_PUBLIC_URL/cms`. Preview uses authenticated `/_brand-preview/<brand-id>/…` routes on that same origin. This keeps editor authentication and Draft Mode cookies on one origin for directory, subdomain and custom-domain brands. Preview authenticates again and checks membership before selecting the brand. The base provider's saved live-preview refresh remains in use.

Exiting preview returns to the published page in the preview language when the brand has a matching public route on the same host. If the page or translation is unpublished, the route belongs to another brand, or the preview context is missing, the editor opens at `/cms`.

## POC boundaries

This composition installs a fresh brand-aware schema. Its migration refuses an existing flat content database. Enabling it for an existing customer requires an explicit content-to-brand assignment migration, backup and rollout procedure; the POC does not guess ownership.

### Store assignments

**Use a dedicated domain or subdomain per Commerce brand and leave the route prefix empty.** Directory mounts are supported for CMS-only sites. In Commerce, sign-in, checkout and account links can drop a directory prefix and open the wrong Store or a missing page.

With commercetools or Shopify, assign brand slugs to the `tenants` array on each storefront in `packages/site-config/localization.ts`. Map every tenant to exactly one Store per active locale. The starter assigns both tenants to each default Store. To separate them, create a second row for that locale with its own Store key, move one slug there and leave only one default. Missing or conflicting assignments fail closed. A brand slug change needs a matching configuration change.

The Store controls cart and order ownership. Guest carts on the same host share a cookie for the same Store and currency. Different Stores or currencies keep separate carts. A locale suffix distinguishes credentials bound to different locales within the same Store and currency. Shopify company carts also distinguish the buyer and company location. Cookies are host-only. Using a shared Store does not transfer credentials between hosts.

Register each Shopify brand’s HTTPS origin, `/account/authorize` callback and `/account/logout/complete` logout callback with the same Shopify customer account client. The callback must return to the host that started sign-in.

For order emails, set `orderLinkOrigin` on a storefront row when the order should open on a different host from `NEXT_PUBLIC_WEB_URL`. Use a bare HTTPS origin such as `https://store.example.com`. A shared Store and locale have one canonical email destination because the order records the Store and locale.

Use a single commercetools project or Shopify shop. The commerce adapter still determines prices and assortments. A second logical Store alone does not create a new Shopify Market or catalog. Search and the separate Storefront HTTP API remain unavailable with Brands.

Use S3 or Vercel Blob with hosted PostgreSQL for Vercel, as with the base provider. The local POC proves the application composition and isolation; it does not provision cloud databases, buckets, domains or a Vercel deployment. Public asset URLs are not private tenant storage. Brand deletion is disabled to prevent accidental tenant cleanup. Adding a route intentionally makes that brand's published content public at the registered address.

## Verification and packaging

Select `payload-brands` in `addOns` (canonical ID `next-hydra/add-on/payload-brands`). This public add-on installs `cms-payload-brands-runtime`, whose provider constraints, package contributions and slot bindings supply the implementation. The baseline CMS owns the extension slots; the add-on owns all tenant/routing code, native plugin dependency, scoped preview and tenant import binding. Customers who omit it receive none of those files or bindings.

Run source routing tests with `pnpm --filter @repo/cms-payload-brands test`. The composition suite covers opt-in installation and rejects unsupported providers. Compose and freshness-check the named workspace before application testing. Verify native tenant selection, editor membership, cross-brand relationships, drafts/versions, forged headers, domain/subdomain/directory routing and scoped links against a fresh PostgreSQL instance. One-off live probes remain maintainer research and are not distributed as package scripts.

Brand navigation includes the scoped home URL and authored brand/footer content. Each registered host serves robots and a sitemap covering its mounted brands. Directory sitemaps cover only that mount. Canonicals, alternate language links and sitemaps skip mounts where a nested route owns the page path. They prefer a dedicated root, then the shortest prefix, breaking ties by hostname and prefix. Preview routes and unpublished translations are excluded. Request-derived scope stays outside persisted caches.

For an existing customer, add an explicit ownership migration before enabling the add-on. Keep Search disabled until the index and query scope support tenants.
