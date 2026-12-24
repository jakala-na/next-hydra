# Brand content proof of concept

Opt-in Payload Brands composition. Web runs on port 3058 and isolated PostgreSQL on 5468. This workspace contains no Commerce or Search integration.

The workspace definition selects Payload and adds `next-hydra/cms/payload-brands` to its `addOns` array. This selects the plugin and request bindings at composition time; ordinary Payload definitions have none of these bindings or dependencies.

From the source checkout:

```sh
pnpm --filter create-next-hydra compose cms-payload-brands
pnpm --filter create-next-hydra compose cms-payload-brands --check
pnpm --dir workspaces/cms-payload-brands/apps/cli cli cms provision --port 5468 --url http://localhost:3058
pnpm --dir workspaces/cms-payload-brands/apps/web build
pnpm --dir workspaces/cms-payload-brands/apps/web start --port 3058
```

The add-on selects its own schema migrations and brand seed. Seeding assumes a fresh database and empty media storage. Recreate both before running `cms provision` or `cms seed` again; no existing-content reconciliation is performed.

The seed creates Atlas and Boreal with the same content slugs, distinct settings, media, and editorial content. Atlas is mounted at `/atlas`; Boreal at `/boreal`. Additional routes demonstrate `atlas.localhost` as a subdomain and `boreal.example.test` as a domain. Use `curl --resolve boreal.example.test:3058:127.0.0.1 http://boreal.example.test:3058/` to verify domain routing without changing DNS.

Payload editor credentials are generated in the private `packages/cms-payload/.cache/editorial.env` file. Preview remains on the editor origin through authenticated `/_brand-preview/<id>/...` mounts, including brands whose public domain differs from the editor. No production domains are registered or exposed by this POC.

The Payload v4 beta uses a fresh tenant-aware initial schema. Recreate the previous WIP editorial database/volume before provisioning; this definition does not migrate v3 prototype content. Node 24.22.1+ is required.

On October 29, 2026, fresh CLI provisioning, the Payload `4.0.0-beta.6` / Next.js 16.4.3 production build and Web typecheck passed with Cache Components enabled. The production verifier passed all eight routing/isolation groups, including locales, three routing forms, forged headers, editorial permissions, relationships, media, authenticated preview and cache invalidation. Starter content now explicitly populates and publishes each locale. Browser tools were disabled, so visual editor/live-preview interaction remains unverified for v4.
