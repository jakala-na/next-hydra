# Brand content proof of concept

Opt-in Payload Brands composition. Web runs on port 3058 and isolated PostgreSQL on 5468. This workspace contains no Commerce or Search integration.

The workspace definition selects Payload and adds `next-hydra/add-on/payload-brands` to its `addOns` array. This selects the plugin and request bindings at composition time; ordinary Payload definitions have none of these bindings or dependencies.

From the source checkout:

```sh
pnpm --filter create-next-hydra compose cms-payload-brands
pnpm --filter create-next-hydra compose cms-payload-brands --check
pnpm --dir workspaces/cms-payload-brands/apps/cli cli cms provision --local --port 5468 --url http://localhost:3058
pnpm --dir workspaces/cms-payload-brands/apps/web build
pnpm --dir workspaces/cms-payload-brands/apps/web start --port 3058
```

This add-on includes its own migrations and tenant content. Use a fresh database and empty media storage. The shared `cms data` commands are unavailable in this composition.

Provisioning creates Atlas and Boreal with the same content slugs, distinct settings, media, and editorial content. Atlas is mounted at `/atlas`; Boreal at `/boreal`. Additional routes demonstrate `atlas.localhost` as a subdomain and `boreal.example.test` as a domain. Use `curl --resolve boreal.example.test:3058:127.0.0.1 http://boreal.example.test:3058/` to verify domain routing without changing DNS.

Payload editor credentials are generated in the private `packages/cms-payload/.cache/editorial.env` file. Preview remains on the editor origin through authenticated `/_brand-preview/<id>/...` mounts, including brands whose public domain differs from the editor. No production domains are registered or exposed by this POC.
