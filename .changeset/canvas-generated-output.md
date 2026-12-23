---
"create-next-hydra": patch
---

The CLI now accepts `catalog:` for a patched dependency when the default pnpm catalog pins the exact version required by the patch.

Workspace composition now skips generated `.canvas/` directories and excludes them from Turbo task inputs. New projects also ignore `.canvas/` and `next-env.d.ts` in Git.
