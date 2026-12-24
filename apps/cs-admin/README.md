# Contentstack Admin

A single project-owned [Stack App](https://www.contentstack.com/docs/developer-hub/app-config-location) manages ordinary stack webhooks. Each destination pairs a branch UID and publishing environment with one HTTPS frontend origin. Add more rows to send the same events to multiple sites. Contentstack posts directly to each frontend, even when the configuration UI is offline.

## Deploy and install

Use one deployment per project. Each stack installation reads its own webhooks, identified by the installation UID. You can use the same URL for multiple stacks within the organization. Keep the app definition and hosting account under your control.

On Vercel, import the same repository as a separate project and choose `apps/cs-admin` as the Root Directory. Enable access to files outside that directory for the workspace lockfile and catalog. Use the checked-in build settings and a stable production URL. The app itself is static and needs no environment variables.

1. On each frontend, set `CONTENTSTACK_SIGNING_PUBLIC_KEY` to the [regional public key](https://www.contentstack.com/docs/headless-cms/secure-your-webhooks) in PEM format. Configure `CONTENTSTACK_API_KEY`, `CONTENTSTACK_BRANCH` (UID) and `CONTENTSTACK_ENVIRONMENT` (name). The receiver verifies signatures and stack identity. A signed event for another pair returns HTTP 204 without expiring tags.
2. Run `pnpm --filter cs-admin build`. Host the contents of `apps/cs-admin/dist/` together on a trusted HTTPS origin that allows framing by your Contentstack UI. Keep control of this origin because the embedded code can edit stack webhooks.
3. Create a private Stack App named **Contentstack Admin** in Developer Hub. Set the UI base URL to the hosted directory and add **App Config** at `/index.html` (adjust for any hosting subdirectory). In [App Permissions](https://www.contentstack.com/docs/developer-hub/api-integration-in-developer-hub-apps), allow reading branches and environments and reading and writing webhooks. The App SDK handles authentication. Keep the app's own Webhooks subscription off to avoid duplicate deliveries. Install on the stack with access to the desired branches.
4. Open the installed app's **App Config**. Add a destination for each branch, publishing environment and trusted frontend. New rows start disabled. **Apply changes** writes directly to the stack and rereads the result. The outer installation Save and Cancel controls do not commit or undo these writes.
5. Verify branch, environment, URL and status under **Stack Settings → Webhooks**. Enable the destination, apply, then publish a test entry and check its execution log there. Each webhook uses full payloads, default signing, automatic retries and successful entry and asset publish and unpublish events for that environment. Only use origins trusted to receive all such payloads.
6. Keep the default 15-minute fallback until a publish returns HTTP 200 with a positive `invalidated` count and you see the change on the site. HTTP 204 means the branch or publishing environment did not match.
7. To reduce background CMS reads, set `CMS_CACHE_MODE=webhook` on that frontend and redeploy. Publish again and check for `"cacheMode": "webhook"` in the response. Repeat for each frontend. Both modes invalidate immediately on delivery. The switch extends the fallback to 24 hours. If you disable delivery, restore `CMS_CACHE_MODE=timed` and redeploy.

The UI reads the stack as its source of truth. It recognizes hooks by installation-specific name, matching `x-cms-gateway` header and expected shape. Leave these identifiers intact. Unexpected definitions require review in Stack Settings. A preflight read detects changes to the loaded routes. Writes are sequential and can partially succeed. On error reload the screen and review saved destinations before retrying. To retire the app, remove its rows and apply **before uninstalling**. Ordinary stack webhooks persist independently of the app.

## Extend the configuration screen

`src/main.tsx` connects to the App SDK once. Register a screen in `src/features.ts` with a unique ID, a label and a React component accepting `{ sdk }`. One feature renders directly. Additional screens share the same App Config location and retain unsaved edits when switching. Grant only the permissions that the installed features use.
