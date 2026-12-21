import type { ByProjectKeyRequestBuilder } from "@commercetools/platform-sdk";
import type {
  AuthUserId,
  InvitationId,
  RedactedEmail,
} from "@repo/company-registration/domain/identity";
import {
  Registration as RegistrationSchema,
  registrationBlocksEmail,
  RegistrationStatus,
} from "@repo/company-registration/domain/registration";
import type {
  Registration,
  RegistrationStatus as RegistrationStatusType,
} from "@repo/company-registration/domain/registration";
import {
  encodeRegistrationQueryCursor,
  normalizeRegistrationQuerySort,
  parseRegistrationQueryCursor,
  RegistrationNotFoundByInvitationId,
  RegistrationQueryFailure,
  registrationQueryCursorFromRecord,
} from "@repo/company-registration/services/registration-queries";
import type {
  RegistrationQueryOperations,
  ListRegistrationsInput,
  RegistrationQueryCursor,
  RegistrationQueryRecord,
  RegistrationQuerySortDirection,
  RegistrationQuerySortField,
} from "@repo/company-registration/services/registration-queries";
import { Registrations } from "@repo/company-registration/services/registrations";
import {
  decodeJsonString,
  VersionedKeyValueStore,
} from "@repo/versioned-store";
import { DateTime, Effect, Layer, Option, Redacted, Schema } from "effect";

import { commercetoolsClientsLayer } from "../client/layers";
import { CommercetoolsRestClient } from "../client/rest-client";
import {
  commercetoolsProviderFailureReason,
  commercetoolsFailureCause,
  commercetoolsRequest,
} from "../client/versioned-write";
import {
  versionedKeyValueStoreLayer,
  versionedKeyValueStoreLayerFrom,
} from "../versioned-store/versioned-store";

interface CommercetoolsCustomObject {
  readonly id: string;
  readonly createdAt: string;
  readonly value: unknown;
  readonly lastModifiedAt: string;
}

const MAX_PROVIDER_BATCH_SIZE = 500;
const DEFAULT_LIST_LIMIT = 20;
const MIN_LIST_LIMIT = 1;
const MAX_LIST_LIMIT = 100;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const normalizeLimit = (limit: number | undefined) => {
  if (limit === undefined) {
    return DEFAULT_LIST_LIMIT;
  }

  return clamp(Math.trunc(limit), MIN_LIST_LIMIT, MAX_LIST_LIMIT);
};

const escapePredicateString = (value: string) =>
  value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');

const cursorPredicate = (cursor: RegistrationQueryCursor) => {
  const id = escapePredicateString(cursor.id);
  const operator = cursor.sort.direction === "asc" ? ">" : "<";

  const sortValue = escapePredicateString(cursor.sort.value);
  const sortField = cursor.sort.field;

  return `${sortField} ${operator} "${sortValue}" or (${sortField} = "${sortValue}" and id ${operator} "${id}")`;
};

const statusPredicate = (status: RegistrationStatusType) =>
  `value(status = "${escapePredicateString(status)}")`;

const invitationIdPredicate = (invitationId: InvitationId) =>
  `value(invitationId = "${escapePredicateString(invitationId)}")`;

const compatibleRegistrationPredicate = "value(storeKey is defined)";

const wherePredicate = ({
  cursor,
  invitationId,
  status,
}: {
  readonly cursor?: RegistrationQueryCursor | undefined;
  readonly invitationId?: InvitationId | undefined;
  readonly status?: RegistrationStatusType | undefined;
}) => {
  const predicates: string[] = [compatibleRegistrationPredicate];

  if (status) {
    predicates.push(statusPredicate(status));
  }

  if (invitationId) {
    predicates.push(invitationIdPredicate(invitationId));
  }

  if (cursor) {
    predicates.push(`(${cursorPredicate(cursor)})`);
  }

  return predicates.length > 0 ? predicates.join(" and ") : undefined;
};

const sortExpressions = (
  field: RegistrationQuerySortField,
  direction: RegistrationQuerySortDirection
) => [`${field} ${direction}`, `id ${direction}`];

const normalizedSearch = (search: string | undefined) => {
  const trimmed = search?.trim().toLowerCase();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
};

const registrationMatchesSearch = (
  registration: Registration,
  search: string | undefined
) => {
  const normalized = normalizedSearch(search);

  if (!normalized) {
    return true;
  }

  const { details } = registration;

  return [
    String(details.companyName),
    Redacted.value(details.contactFirstName),
    Redacted.value(details.contactLastName),
    Redacted.value(details.email),
    details.vatId ? Redacted.value(details.vatId) : "",
  ].some((value) => value.toLowerCase().includes(normalized));
};

const RegistrationJson = Schema.toCodecJson(RegistrationSchema);
const UnknownStringRecord = Schema.Record(Schema.String, Schema.Unknown);

const decodeUnknownStringRecord = (value: unknown) =>
  Option.getOrUndefined(Schema.decodeUnknownOption(UnknownStringRecord)(value));

const tagFromStatus = (
  status: Registration["status"]
): Registration["_tag"] => {
  switch (status) {
    case "awaiting_approval": {
      return "AwaitingApprovalRegistration";
    }
    case "approval_processing": {
      return "ApprovalProcessingRegistration";
    }
    case "approved": {
      return "ApprovedRegistration";
    }
    case "rejected": {
      return "RejectedRegistration";
    }
    default: {
      return status satisfies never;
    }
  }
};

const withoutTopLevelTag = (value: unknown) => {
  const record = decodeUnknownStringRecord(value);

  if (!record) {
    return value;
  }

  const { _tag, ...rest } = record;

  return rest;
};

const withTopLevelTagFromStatus = (value: unknown) => {
  const record = decodeUnknownStringRecord(value);

  if (!record || record._tag !== undefined) {
    return value;
  }

  const status = Option.getOrUndefined(
    Schema.decodeUnknownOption(RegistrationStatus)(record.status)
  );

  if (!status) {
    return value;
  }

  return {
    _tag: tagFromStatus(status),
    ...record,
  };
};

export const encodeRegistrationStorageValue = (registration: Registration) =>
  Schema.encodeEffect(RegistrationJson)(registration).pipe(
    Effect.map(withoutTopLevelTag)
  );

const decodeRegistrationValue = (
  value: unknown
): Effect.Effect<Registration, Schema.SchemaError> => {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Tells the two stored encodings apart; each branch decodes with the schema.
  if (typeof value === "string") {
    return decodeJsonString(RegistrationSchema, value);
  }

  return Schema.decodeUnknownEffect(RegistrationJson)(
    withTopLevelTagFromStatus(value)
  );
};

const queryCustomObjects = ({
  apiRoot,
  container,
  cursor,
  invitationId,
  sort,
  status,
  limit,
}: {
  readonly apiRoot: ByProjectKeyRequestBuilder;
  readonly container: string;
  readonly cursor?: RegistrationQueryCursor | undefined;
  readonly invitationId?: InvitationId | undefined;
  readonly sort: {
    readonly field: RegistrationQuerySortField;
    readonly direction: RegistrationQuerySortDirection;
  };
  readonly status?: RegistrationStatusType | undefined;
  readonly limit: number;
}) =>
  commercetoolsRequest(
    "Failed to query Commercetools registration Custom Objects",
    async () => {
      const where = wherePredicate({ cursor, invitationId, status });
      const response = await apiRoot
        .customObjects()
        .withContainer({ container })
        .get({
          queryArgs: {
            limit,
            offset: 0,
            sort: sortExpressions(sort.field, sort.direction),
            withTotal: false,
            ...(where ? { where } : {}),
          },
        })
        .execute();

      return response.body;
    }
  ).pipe(
    Effect.mapError((error) => {
      const cause = commercetoolsFailureCause(error);

      return new RegistrationQueryFailure({
        cause,
        message: `Failed to list registrations: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
        operation: "list",
        reason: commercetoolsProviderFailureReason(cause),
      });
    })
  );

const decodeCustomObject = (customObject: CommercetoolsCustomObject) =>
  Effect.gen(function* () {
    const registration = yield* decodeRegistrationValue(
      customObject.value
    ).pipe(
      Effect.mapError(
        (cause) =>
          new RegistrationQueryFailure({
            cause,
            message: `Failed to list registrations: ${
              cause instanceof Error ? cause.message : String(cause)
            }`,
            operation: "list",
            reason: "invalidData",
          })
      )
    );
    const createdAt = DateTime.make(customObject.createdAt);
    const lastModifiedAt = DateTime.make(customObject.lastModifiedAt);

    if (Option.isNone(createdAt)) {
      return yield* new RegistrationQueryFailure({
        cause: new Error(
          `Invalid custom object createdAt ${customObject.createdAt}`
        ),
        message: `Failed to list registrations: Invalid custom object createdAt ${customObject.createdAt}`,
        operation: "list",
        reason: "invalidData",
      });
    }

    if (Option.isNone(lastModifiedAt)) {
      return yield* new RegistrationQueryFailure({
        cause: new Error(
          `Invalid custom object lastModifiedAt ${customObject.lastModifiedAt}`
        ),
        message: `Failed to list registrations: Invalid custom object lastModifiedAt ${customObject.lastModifiedAt}`,
        operation: "list",
        reason: "invalidData",
      });
    }

    return {
      createdAt: DateTime.toDateUtc(createdAt.value),
      id: customObject.id,
      lastModifiedAt: DateTime.toDateUtc(lastModifiedAt.value),
      registration,
    } satisfies RegistrationQueryRecord;
  });

export interface RegistrationsLayerOptions {
  readonly container: string;
}

const makeRegistrationQueries = ({
  apiRoot,
  container,
}: RegistrationsLayerOptions & {
  readonly apiRoot: ByProjectKeyRequestBuilder;
}) => {
  const findByInvitationId = Effect.fn(
    "CommercetoolsRegistrations.findByInvitationId"
  )(function* (invitationId: InvitationId) {
    const response = yield* queryCustomObjects({
      apiRoot,
      container,
      invitationId,
      limit: 1,
      sort: { direction: "desc", field: "lastModifiedAt" },
      status: "approved",
    }).pipe(
      Effect.mapError(
        (error) =>
          new RegistrationQueryFailure({
            cause: error.cause,
            message: `Failed to find registration for invitation ${invitationId}: ${error.message}`,
            operation: "findByInvitationId",
            reason: error.reason,
          })
      )
    );
    const [customObject] = response.results;

    if (!customObject) {
      return yield* new RegistrationNotFoundByInvitationId({
        invitationId,
        message: `Registration for invitation ${invitationId} was not found`,
      });
    }

    const record = yield* decodeCustomObject(customObject).pipe(
      Effect.mapError(
        (error) =>
          new RegistrationQueryFailure({
            cause: error.cause,
            message: `Failed to find registration for invitation ${invitationId}: ${error.message}`,
            operation: "findByInvitationId",
            reason: error.reason,
          })
      )
    );

    if (
      record.registration._tag !== "ApprovedRegistration" ||
      record.registration.invitationId !== invitationId
    ) {
      return yield* Effect.die(
        new Error(
          `Registration invitation query returned an incompatible record for ${invitationId}`
        )
      );
    }

    return record.registration;
  });

  const list = Effect.fn("CommercetoolsRegistrations.list")(function* (
    input: ListRegistrationsInput
  ) {
    const limit = normalizeLimit(input.limit);
    const sort = normalizeRegistrationQuerySort(input.sort);
    const cursor = yield* parseRegistrationQueryCursor(input.cursor, sort);
    const search = normalizedSearch(input.search);

    if (!search) {
      const response = yield* queryCustomObjects({
        apiRoot,
        container,
        cursor,
        limit: clamp(limit + 1, MIN_LIST_LIMIT, MAX_PROVIDER_BATCH_SIZE),
        sort,
        status: input.status,
      });
      const records = yield* Effect.all(
        response.results.map(decodeCustomObject)
      );
      const items = records.slice(0, limit);

      const last = items.at(-1);
      const nextCursor =
        records.length > limit && last
          ? encodeRegistrationQueryCursor(
              registrationQueryCursorFromRecord(last, sort)
            )
          : undefined;

      return nextCursor ? { items, nextCursor } : { items };
    }

    let providerCursor = cursor;
    const matched: RegistrationQueryRecord[] = [];
    let hasMoreProviderRecords = true;

    while (matched.length <= limit && hasMoreProviderRecords) {
      const response = yield* queryCustomObjects({
        apiRoot,
        container,
        cursor: providerCursor,
        limit: MAX_PROVIDER_BATCH_SIZE,
        sort,
        status: input.status,
      });
      const records = yield* Effect.all(
        response.results.map(decodeCustomObject)
      );

      matched.push(
        ...records.filter((record) =>
          registrationMatchesSearch(record.registration, input.search)
        )
      );

      const lastProviderRecord = records.at(-1);
      providerCursor = lastProviderRecord
        ? registrationQueryCursorFromRecord(lastProviderRecord, sort)
        : undefined;
      hasMoreProviderRecords =
        records.length === MAX_PROVIDER_BATCH_SIZE &&
        providerCursor !== undefined;
    }

    const items = matched.slice(0, limit);

    const last = items.at(-1);
    const nextCursor =
      matched.length > limit && last
        ? encodeRegistrationQueryCursor(
            registrationQueryCursorFromRecord(last, sort)
          )
        : undefined;

    return nextCursor ? { items, nextCursor } : { items };
  });

  const hasBlockingEmail = Effect.fn(
    "CommercetoolsRegistrations.hasBlockingEmail"
  )(function* (email: RedactedEmail, verifiedAuthUserId?: AuthUserId) {
    for (const status of [
      "awaiting_approval",
      "approval_processing",
      "approved",
    ] as const) {
      let cursor: string | undefined;

      do {
        const result = yield* list({
          limit: MAX_LIST_LIMIT,
          status,
          ...(cursor === undefined ? {} : { cursor }),
        });

        if (
          result.items.some((item) =>
            registrationBlocksEmail(
              item.registration,
              email,
              verifiedAuthUserId
            )
          )
        ) {
          return true;
        }

        cursor = result.nextCursor;
      } while (cursor !== undefined);
    }

    return false;
  });

  return {
    findByInvitationId,
    hasBlockingEmail,
    list,
  } satisfies RegistrationQueryOperations;
};

const registrationsImplementationLayer = (options: RegistrationsLayerOptions) =>
  Layer.effect(
    Registrations,
    Effect.gen(function* () {
      const { apiRoot } = yield* CommercetoolsRestClient;
      const store = yield* VersionedKeyValueStore;
      const registrations = yield* Registrations.pipe(
        Effect.provide(Registrations.layerStorage),
        Effect.provideService(VersionedKeyValueStore, store)
      );
      return {
        ...registrations,
        ...makeRegistrationQueries({ apiRoot, ...options }),
      };
    })
  );

export const registrationsLayerFrom = ({
  apiRoot,
  container,
}: RegistrationsLayerOptions & {
  readonly apiRoot: ByProjectKeyRequestBuilder;
}) =>
  registrationsImplementationLayer({ container }).pipe(
    Layer.provide(
      Layer.merge(
        CommercetoolsRestClient.testLayer(apiRoot),
        versionedKeyValueStoreLayerFrom({ apiRoot, container })
      )
    )
  );
export const registrationsLayer = (options: RegistrationsLayerOptions) =>
  registrationsImplementationLayer(options).pipe(
    Layer.provide(
      Layer.merge(
        commercetoolsClientsLayer,
        versionedKeyValueStoreLayer(options)
      )
    )
  );
