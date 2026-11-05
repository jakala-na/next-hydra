<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## App-owned source

This Merchant Center app is the complete frontend source installed by its app recipe. Keep its shell, screens, browser authentication, routing, GraphQL operations and UI dependencies here. It is an intentional exception to the repository's thin application wrappers convention.

Reuse provider-neutral registration schemas, permissions, HTTP contracts and workflows from their owning packages. Keep native backend token verification and shared native permission mapping in the commercetools provider. Do not put Merchant Center UI or routes into domain packages.
