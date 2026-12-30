# Branded Payload storefront

This B2C workspace uses Clerk and one commercetools project. Configure the existing commerce and authentication credentials in the ignored Web environment. Follow the [Payload provisioning instructions](../../packages/cms-payload/README.md) with a fresh database, port 5478 for local PostgreSQL and `http://localhost:3068` for Web.

**Use a dedicated domain or subdomain per Commerce brand and leave the route prefix empty.** Directory mounts are supported for CMS-only sites. In Commerce, sign-in, checkout and account links can drop a directory prefix and open the wrong Store or a missing page. Use `atlas.localhost` and `boreal.example.test` on port 3068 for host routing. Resolve both to loopback for local testing. Guest cookies stay on the current host, even with a shared Store.

The same-host directory examples below exercise cart persistence only. Keep directory routing outside individual Commerce links. A future solution should handle the mount at the application routing boundary.

[Store assignments](packages/site-config/localization.ts) demonstrate both cart policies in one browser.

| Locale | Atlas | Boreal | Expected guest behavior |
| --- | --- | --- | --- |
| en-US | default-store, USD | default-store, USD | Add in Atlas and open the same cart in Boreal. |
| fr-FR | default-store, EUR | de-fr-uk, EUR | Add a different item in each brand. Switching back restores each cart. |

Use the region selector to switch languages. The project needs published English and French products and matching Store prices in the currencies shown above. CMS provisioning imports the two brands and their product collection blocks. It leaves the shared commerce project unchanged.
