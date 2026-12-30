# Payload editorial demonstration

This named definition materializes the CMS-only Payload provider. PostgreSQL, the native editor, public pages and API routes run with Next.js Cache Components enabled. The local instance uses port 3018; local database provisioning defaults to 5448.

From the source checkout, with Docker running, compose and check the workspace. Run provisioning once on a fresh database.

```sh
pnpm --filter create-next-hydra compose cms-payload
pnpm --filter create-next-hydra compose cms-payload --check
pnpm --dir workspaces/cms-payload --filter cli cli cms provision --local
pnpm --dir workspaces/cms-payload --filter web dev:app --port 3018
```

Open [the editor](http://localhost:3018/cms) with the private credentials in `packages/cms-payload/.cache/editorial.env` inside the workspace. Change the homepage hero, save a draft and check live preview. Publish and reload the homepage in a separate browser session. See [the provider guide](../../packages/cms-payload/README.md) for updates, storage and Search.

This definition omits Commerce and Search. The full `storefront-payload` workspace selects both. Use `cms provision --local` for Docker or the hosted command below. Both install the same tracked content profile into a fresh database and empty media storage. Preserve the migration state for future `cms data setup` runs.

## Standalone Vercel demo

The project root is `workspaces/cms-payload/apps/web`. Use Node 24.x, allow sources outside the root and keep Vercel Authentication enabled for **All Deployments** during setup. The [Vercel configuration](apps/web/vercel.json) installs composition tooling, composes this workspace and builds Web in Turbo. Functions run in `iad1` alongside the Neon project in AWS `us-east-1`. The build never migrates or seeds.

1. Connect a dedicated Neon resource through Vercel Marketplace to Production only. Keep Preview disabled until it has isolated data, storage, secrets and an editor origin. Leave `DATABASE_URI` unset so the CLI selects the direct connection for migrations and Web uses the pooler.
2. Create a **Public** bucket named `editorial-media-public` on the same Neon branch. Neon fixes visibility at creation. Set `PAYLOAD_STORAGE=s3`, `S3_BUCKET=editorial-media-public`, `S3_FORCE_PATH_STYLE=true` and `S3_REGION=us-east-1`. Set `S3_PUBLIC_URL` to the Marketplace `AWS_ENDPOINT_URL_S3` value followed by `/editorial-media-public`. Keep the Marketplace AWS credentials server-side. Media is immediately public, even while the site is protected. Configure [bucket CORS](../../packages/cms-payload/README.md#postgresql-storage-and-vercel) for the editor's exact HTTPS origin.
3. Set both `NEXT_PUBLIC_WEB_URL` and `PAYLOAD_PUBLIC_URL` to that origin, and `CMS_HOMEPAGE_SLUG=home`. Generate independent random `PAYLOAD_SECRET` and `REVALIDATION_SECRET` values. Save these in a secret manager before setting them as Vercel Secrets. A CLI environment pull cannot recover their values.
4. Configure [password recovery](../../packages/cms-payload/README.md#editor-access-and-password-recovery) with `RESEND_FROM` and `RESEND_TOKEN` in Web. Use a reachable address for the administrator.
5. For **first bootstrap only**, supply a private file containing the same production values plus `PAYLOAD_ADMIN_EMAIL` and `PAYLOAD_ADMIN_PASSWORD`. Keep both admin values out of Vercel. Confirm the database branch and empty bucket before running this command from `apps/cli`.

   ```sh
   pnpm cli --env-file /absolute/path/to/bootstrap.env cms provision
   ```

For subsequent releases apply any pending migrations once, then deploy without reseeding. Verify protected access, `/cms` login, articles, `/sitemap.xml`, signed uploads and public Neon originals and responsive images served through `/_next/image`. When switching domains, update both origin variables and bucket CORS together before rebuilding.
