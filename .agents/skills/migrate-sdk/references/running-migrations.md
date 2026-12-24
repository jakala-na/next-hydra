# Running migrations

## Preview the selection

Use the project's existing `migrate.config.ts` and confirm the destination environment and store before running writes. Plan a definition by ID or select a group. In a forward run, `--with-dependencies` adds the required prerequisites to that selection.

```sh
pnpm exec migrate run books --with-dependencies --plan
pnpm exec migrate run books --with-dependencies
pnpm exec migrate status books
pnpm exec migrate messages books
```

Plan the full group and any definition operators run on its own, using the actual CLI config. Compare the selected definitions and their order. Run a targeted fixture with only the destination settings it needs. For example, exercise publication with no stock location configured if stock is independent.

For a small first run, `--limit` counts eligible attempts per definition. If a dependent needs a fully populated prerequisite, run that prerequisite to completion before exercising the dependent with a limit.

## Choose what to rerun

| Operator intent | Option |
| --- | --- |
| Continue discovery and process eligible items | Run normally. |
| Retry saved failures with current source data | `--failed` |
| Revisit one source identity | `--id <encoded-identity>` on a single definition |
| Start discovery over and keep unchanged-item checks | `--rescan` |
| Reapply changed mapping code to already migrated items | `--update` |
| Reapply the mapping for one migrated item | `--id <encoded-identity> --update` |

An unchanged rerun should skip successful items whose versions still match. Change an input that affects an item's writes and verify it runs again. Change an unrelated field and verify the item is skipped. To verify recovery, fail an item after its first acknowledged write. Check that its journal contains the write and that independent items still succeed. Fix the cause and verify which writes the retry makes.

When changing a source identity or tracking contract, verify the upgrade with a store from the previous version. An incompatible contract blocks execution against existing item state. A new definition ID starts a separate state namespace. If you choose a new ID, verify that its first run finds existing owned resources by destination key. [Migration contract compatibility](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/learn/migration-stores.mdx#migration-contract-and-compatibility)

## Compensate owned changes

Preview rollback with `pnpm exec migrate rollback books --plan` if the definition implements compensation. For rollback, `--with-dependencies` expands to dependents and orders them before the selected prerequisite. Review that expanded scope. Reserve orphan rollback for an authoritative source scan where absence is a deliberate removal signal.

For selection rules and flags, read the [CLI guide](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/operate/cli.mdx). For a run hosted beyond a request or worker lifetime, read the [Workflow SDK recipe](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/cookbook/workflow-sdk.mdx).
