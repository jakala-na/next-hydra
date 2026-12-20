import type Migration from "contentful-migration";

export function createMigrationParser(
  request: (input: { method: string; url: string }) => {
    items: unknown[];
    total: number;
  },
  config: { requestBatchSize: number }
): (script: (migration: Migration) => Promise<void>) => Promise<{
  batches: {
    intent: {
      toPlanMessage: () => {
        heading: string;
        details?: string[];
        sections?: { heading: string; details?: string[] }[];
      };
    };
    requests: unknown[];
  }[];
  stepsValidationErrors: unknown[];
  payloadValidationErrors: unknown[];
  getValidationErrors: () => unknown[];
  getRuntimeErrors: () => unknown[];
}>;
