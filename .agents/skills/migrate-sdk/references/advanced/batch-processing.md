# Batch processing

Choose `processBatch` when a bulk endpoint or a shared lookup gives several source items work they can do together. Use `process` with item concurrency when each item calls the destination independently. A definition chooses one processing style.

## Settle each item

1. Prepare the admitted items from the current source window. Validate the requests and choose a key that lets you match each provider result to its source item. Keep the match stable if the provider returns results out of order.
2. Send the bulk request. If it starts an asynchronous job, use the provider's per-record results to decide which writes succeeded. A job receipt tells you which job to inspect.
3. Return exactly one `item.settle(effect)` for each admitted item. Inside the settlement, journal the confirmed change through the destination helper or a typed descriptor. Stage a tracking record for a successful item if its contract requires one. Fail the item with its own error when the provider rejects that record. Include a settlement for items that fail local validation before submission.

The SDK checks the returned settlements before running them. Each settlement runs in its item's own tracking scope. The SDK saves every item outcome before advancing the source cursor. A failed item can have a saved outcome, so it can be retried even after the cursor advances.

## Recover a partial batch

Suppose a request imports 49 Products and rejects one. Save 49 successful outcomes and one failed outcome. After fixing the rejected record, run the definition with `--failed` and check that it resubmits only that item. Also exercise a lost response. The provider may have accepted some writes before the SDK had any outcomes to save. Use stable resource keys, provider idempotency, or a saved job receipt when the provider supports resuming it.

Read the [Process Batch Pipeline contract](https://github.com/asgorobets/migrate-sdk/blob/b431a33/apps/docs/content/docs/learn/defining-migrations.mdx#process-batch-pipeline) when implementing settlements. Use the [Commercetools Import API example](https://github.com/asgorobets/migrate-sdk/blob/b431a33/packages/commercetools/examples/product-import-batch-migration.ts) when adapting an asynchronous bulk job.
