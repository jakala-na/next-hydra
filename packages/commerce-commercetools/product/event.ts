import type { CatalogChange } from "@repo/commerce-core/product/cache-tags";
import { Schema } from "effect";

import { decodeConnectProxyEvent } from "../connect-proxy/events";

const NativeEvent = Schema.Struct({
  notificationType: Schema.NonEmptyString,
  projectKey: Schema.NonEmptyString,
  resource: Schema.Struct({
    id: Schema.NonEmptyString,
    typeId: Schema.NonEmptyString,
  }),
});

interface CommercetoolsCatalogEventResult {
  readonly status: number;
  readonly change?: CatalogChange;
}

export const decodeCommercetoolsCatalogEvent = (
  headers: Headers,
  body: string,
  options: {
    readonly secret: string;
    readonly projectKey: string;
    readonly now: number;
  }
): CommercetoolsCatalogEventResult => {
  const decoded = decodeConnectProxyEvent(headers, body, options);
  if (!("event" in decoded) || !decoded.event) {
    return decoded;
  }
  const { event } = decoded;
  if (
    ![
      "ResourceCreated",
      "ResourceUpdated",
      "ResourceDeleted",
      "Message",
    ].includes(event.notificationType)
  ) {
    return { status: 204 };
  }
  const native = Schema.decodeUnknownOption(NativeEvent)(event.data);
  if (
    native._tag === "None" ||
    native.value.projectKey !== options.projectKey ||
    native.value.notificationType !== event.notificationType ||
    native.value.resource.id !== event.resourceId ||
    native.value.resource.typeId !== event.resourceTypeId
  ) {
    return { status: 400 };
  }
  if (event.resourceTypeId === "product") {
    return { change: { id: event.resourceId, kind: "product" }, status: 202 };
  }
  if (event.resourceTypeId === "category") {
    return { change: { kind: "category" }, status: 202 };
  }
  if (
    [
      "inventory-entry",
      "standalone-price",
      "product-discount",
      "product-type",
      "product-selection",
      "product-tailoring",
      "store",
      "channel",
    ].includes(event.resourceTypeId)
  ) {
    return { change: { kind: "catalog" }, status: 202 };
  }
  return { status: 204 };
};
