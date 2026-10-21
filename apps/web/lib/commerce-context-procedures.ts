import { NextRequestApi } from "@repo/actions/next-request";
import { NextServer } from "@repo/actions/next-server";
import {
  BUSINESS_UNIT_COOKIE_NAME,
  BUSINESS_UNIT_COOKIE_OPTIONS,
} from "@repo/commerce-b2b/commerce-context/business-unit-cookie";
import { PURCHASING_CONTEXT_COOKIE_NAME } from "@repo/commerce-core/commerce-context/purchasing-context-cookie";
import { CommerceBusinessUnitId } from "@repo/commerce-core/domain/commerce-account";
import { Effect, Option, Schema } from "effect";

/** Reserved channel for ActionClient; invalid selectors currently no-op. */
export class SelectBusinessUnitActionError extends Schema.TaggedError<SelectBusinessUnitActionError>()(
  "SelectBusinessUnitActionError",
  {
    message: Schema.String,
  }
) {}

export const SelectBusinessUnitInput = Schema.String;

export const selectBusinessUnitProgram = Effect.fn(
  "BuyingContext.selectBusinessUnit"
)(function* (businessUnitId: string) {
  const selectedBusinessUnitId = Option.getOrUndefined(
    Schema.decodeUnknownOption(CommerceBusinessUnitId)(businessUnitId)
  );
  if (selectedBusinessUnitId === undefined) {
    return null;
  }

  const request = yield* NextRequestApi;
  const cookieStore = yield* request.getCookies();
  const next = yield* NextServer;

  yield* Effect.sync(() => {
    cookieStore.delete(PURCHASING_CONTEXT_COOKIE_NAME);
    cookieStore.set(
      BUSINESS_UNIT_COOKIE_NAME,
      selectedBusinessUnitId,
      BUSINESS_UNIT_COOKIE_OPTIONS
    );
  });
  yield* next.refresh();
  return null;
});
