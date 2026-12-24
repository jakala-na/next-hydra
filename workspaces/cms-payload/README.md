# Payload editorial demonstration

This named definition materializes the CMS-only Payload provider. PostgreSQL, the native editor, public pages and API routes run with Next.js Cache Components enabled. The local instance uses port 3018; local database provisioning defaults to 5448.

See [the provider guide](../../packages/cms-payload/README.md) for composition, Docker provisioning, private credential locations, verification and Vercel setup. Refresh canonical source with `pnpm --filter create-next-hydra compose cms-payload` and require `--check` to pass before testing this workspace.

This definition omits Commerce and Search; the full `storefront-payload` workspace selects both. Use `cms provision --demo` or `cms seed --demo` for the maintainer demonstration with Drupal's starter articles, local images and template announcement. Both seed modes require a fresh database and empty media storage. The checked-in Vercel settings describe a deployment workflow; no hosted deployment has been performed by the local verification.
