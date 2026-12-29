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

Use a fresh database, empty media storage and a new state directory. This workspace includes English and Canadian French. The shared importer runs once per brand. Use `cms provision --directory <path>` for custom files on both sites or `cms data setup --brand atlas --directory <path>` for a targeted update.

Provisioning creates Atlas and Boreal with the same content slugs, distinct settings, media, and editorial content. Atlas is mounted at `/atlas`; Boreal at `/boreal`. Additional routes demonstrate `atlas.localhost` as a subdomain and `boreal.example.test` as a domain. Use `curl --resolve boreal.example.test:3058:127.0.0.1 http://boreal.example.test:3058/` to verify domain routing without changing DNS.

Payload editor credentials are generated in the private `packages/cms-payload/.cache/editorial.env` file. Preview remains on the editor origin through authenticated `/_brand-preview/<id>/...` mounts, including brands whose public domain differs from the editor. For Vercel, use `workspaces/cms-payload-brands/apps/web` as the project root. Register each additional domain on the project and in Payload under Brand Routes. Keep the shared editor origin for preview and signed uploads.
