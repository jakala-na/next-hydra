import { CustomerArea } from "@repo/design-system/components/layout/customer-area";
import { getTranslations } from "@repo/i18n";
import type { Locale } from "@repo/i18n/types";
import { DateTime, Option, Schema } from "effect";
import type { Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { ReactNode } from "react";

import { FindOrderDetailInput, OrderStatus } from "../domain/order-history";
import type {
  OrderAddress,
  OrderDetail,
  OrderPage,
  ListOrdersInput,
} from "../domain/order-history";
import { CommerceLocale, storeConfiguration } from "../store";
import { orderHistoryInput, orderHistorySearch } from "./history-selection";
import type { OrderSearchParams } from "./history-selection";
import { formatOrderMoney } from "./presentation";
import type { OrderPageResult } from "./presentation";

export type { OrderSearchParams } from "./history-selection";

const href = (
  locale: Locale,
  input?: Pick<ListOrdersInput, "stores" | "filters" | "after">
) => {
  const query = input ? orderHistorySearch(input) : new URLSearchParams();
  // SAFETY: This path is authored here; selected values are encoded as URL parameters.
  return `/${locale}/account/orders${query.size ? `?${query}` : ""}` as Route;
};
const historyMessages = async (locale: Locale) =>
  await getTranslations({ locale, namespace: "web.orderHistory" });
type OrderText = (
  key: Parameters<Awaited<ReturnType<typeof historyMessages>>>[0]
) => string;
const ReadFailure = ({
  locale,
  reason,
  t,
  emailAccess = false,
}: {
  readonly locale: Locale;
  readonly reason: string;
  readonly t: OrderText;
  readonly emailAccess?: boolean;
}) => {
  let message = t("unavailable");
  switch (reason) {
    case "accessDenied": {
      message = t("accessDenied");
      break;
    }
    case "configuration": {
      message = t("configuration");
      break;
    }
    case "invalidFilter": {
      message = t("invalidFilter");
      break;
    }
    case "invalidCursor": {
      message = t("invalidCursor");
      break;
    }
    default: {
      break;
    }
  }
  return (
    <section className="mx-auto grid max-w-4xl gap-4 px-4 py-8">
      <h1 className="font-semibold text-2xl">{t("title")}</h1>
      <p role="alert">{message}</p>
      {emailAccess ? null : (
        <>
          <Link href={href(locale)}>{t("firstPage")}</Link>
          <Link href={`/${locale}/account`}>{t("account")}</Link>
        </>
      )}
    </section>
  );
};
/** Presentation receives an explicit read result and has no request or provider dependencies. */
export function OrderListingView({
  locale,
  input,
  result,
  t,
}: {
  readonly locale: Locale;
  readonly input: ListOrdersInput;
  readonly result: OrderPageResult<OrderPage>;
  readonly t: OrderText;
}) {
  if (result.error !== undefined) {
    return <ReadFailure locale={locale} reason={result.error} t={t} />;
  }
  const store =
    input.stores._tag === "SingleStore" ? input.stores.storeKey : undefined;
  const stores = [...new Set(storeConfiguration.map((item) => item.storeKey))];
  const form = orderHistorySearch(input);
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "UTC",
  });
  return (
    <CustomerArea
      accountLabel={t("account")}
      description={t("description")}
      navigation={[
        { href: `/${locale}/account`, label: t("account") },
        { current: true, href: href(locale, input), label: t("title") },
      ]}
      title={t("title")}
    >
      <form
        className="mb-6 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-3"
        key={form.toString()}
        method="get"
      >
        <label className="grid gap-1" htmlFor="order-store">
          {t("store")}
          <select
            className="rounded-md border bg-background px-3 py-2"
            defaultValue={store ?? ""}
            id="order-store"
            name="store"
          >
            <option value="">{t("allStores")}</option>
            {stores.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </label>
        {(["number", "purchaseOrderNumber"] as const).map((name) => (
          <label className="grid gap-1" htmlFor={`order-${name}`} key={name}>
            {t(name === "number" ? "orderNumberFilter" : "purchaseOrderFilter")}
            <input
              className="rounded-md border bg-background px-3 py-2"
              defaultValue={form.get(name) ?? ""}
              id={`order-${name}`}
              name={name}
              type="text"
            />
          </label>
        ))}
        {(["from", "to"] as const).map((name) => (
          <label className="grid gap-1" htmlFor={`order-${name}`} key={name}>
            {t(name === "from" ? "dateFrom" : "dateTo")}
            <input
              className="rounded-md border bg-background px-3 py-2"
              defaultValue={form.get(name) ?? ""}
              id={`order-${name}`}
              name={name}
              type="date"
            />
          </label>
        ))}
        {(["payment", "fulfillment", "cancellation"] as const).map((name) => (
          <label className="grid gap-1" htmlFor={`order-${name}`} key={name}>
            {t(name)}
            <select
              className="rounded-md border bg-background px-3 py-2"
              defaultValue={form.get(name) ?? ""}
              id={`order-${name}`}
              name={name}
            >
              <option value="">{t("anyStatus")}</option>
              {OrderStatus.fields[name].literals.map((value) => (
                <option key={value} value={value}>
                  {t(`status.${value}`)}
                </option>
              ))}
            </select>
          </label>
        ))}
        <div className="flex items-center gap-4">
          <button className="rounded-md border px-4 py-2" type="submit">
            {t("apply")}
          </button>
          <Link
            className="underline"
            href={href(locale, { stores: input.stores })}
          >
            {t("clearFilters")}
          </Link>
        </div>
      </form>
      {result.value.items.length === 0 ? (
        <p role="status">
          {result.value.nextCursor ? t("emptyPage") : t("empty")}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                {(
                  [
                    "order",
                    "purchaseOrder",
                    "date",
                    "store",
                    "payment",
                    "fulfillment",
                    "total",
                  ] as const
                ).map((key) => (
                  <th className="border-b p-3" key={key} scope="col">
                    {t(key)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.value.items.map((order) => {
                // SAFETY: IDs are opaque provider values encoded into a single route segment.
                const destination =
                  `/${locale}/account/orders/${encodeURIComponent(order.id)}${form.size ? `?${form}` : ""}` as Route;
                return (
                  <tr key={order.id}>
                    <th className="border-b p-3" scope="row">
                      <Link className="underline" href={destination}>
                        {order.number ?? order.id}
                      </Link>
                      {order.status.cancellation === "cancelled" ? (
                        <span className="block">{t("status.cancelled")}</span>
                      ) : null}
                    </th>
                    <td className="border-b p-3">
                      {order.purchaseOrderNumber ?? "—"}
                    </td>
                    <td className="border-b p-3">
                      <time dateTime={DateTime.formatIso(order.createdAt)}>
                        {date.format(DateTime.toDateUtc(order.createdAt))}
                      </time>
                    </td>
                    <td className="border-b p-3">
                      {order.storeKey ?? t("unattributed")}
                    </td>
                    <td className="border-b p-3">
                      {t(`status.${order.status.payment}`)}
                    </td>
                    <td className="border-b p-3">
                      {t(`status.${order.status.fulfillment}`)}
                    </td>
                    <td className="whitespace-nowrap border-b p-3">
                      {formatOrderMoney(order.total.money, locale)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {result.value.nextCursor ? (
        <Link
          className="mt-6 inline-block underline"
          href={href(locale, { ...input, after: result.value.nextCursor })}
        >
          {result.value.items.length ? t("nextPage") : t("continueSearch")}
        </Link>
      ) : null}
    </CustomerArea>
  );
}
const Address = ({ value }: { readonly value: OrderAddress }) => (
  <address className="not-italic">
    {[
      value.recipient,
      value.company,
      value.addressLine1,
      value.addressLine2,
      [value.city, value.region, value.postalCode].filter(Boolean).join(" "),
      value.country,
    ]
      .filter(Boolean)
      .map((line, index) => (
        <p key={`${index}:${line}`}>{line}</p>
      ))}
  </address>
);
const DetailArea = ({
  emailAccess,
  title,
  locale,
  history,
  t,
  children,
}: {
  readonly emailAccess: boolean;
  readonly title: string;
  readonly locale: Locale;
  readonly history?: ListOrdersInput;
  readonly t: OrderText;
  readonly children: ReactNode;
}) =>
  emailAccess ? (
    <section className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="font-semibold text-2xl">{title}</h1>
      {children}
    </section>
  ) : (
    <CustomerArea
      accountLabel={t("account")}
      description={t("detailDescription")}
      navigation={[
        { href: `/${locale}/account`, label: t("account") },
        { current: true, href: href(locale, history), label: t("title") },
      ]}
      title={title}
    >
      {children}
    </CustomerArea>
  );
export function OrderDetailView({
  locale,
  input,
  result,
  t,
  emailAccess = false,
  history,
}: {
  readonly locale: Locale;
  readonly input: FindOrderDetailInput;
  readonly history?: ListOrdersInput;
  readonly result: OrderPageResult<Option.Option<OrderDetail>>;
  readonly t: OrderText;
  readonly emailAccess?: boolean;
}) {
  if (result.error !== undefined) {
    return (
      <ReadFailure
        locale={locale}
        reason={result.error}
        t={t}
        emailAccess={emailAccess}
      />
    );
  }
  if (Option.isNone(result.value)) {
    notFound();
  }
  const order = result.value.value;
  const back = history ?? { ...input, limit: 20 };
  return (
    <DetailArea
      emailAccess={emailAccess}
      locale={locale}
      history={back}
      t={t}
      title={`${t("order")} ${order.number ?? order.id}`}
    >
      {emailAccess ? null : (
        <Link className="underline" href={href(locale, back)}>
          {t("back")}
        </Link>
      )}
      <dl className="my-6 grid gap-3 sm:grid-cols-2">
        <div>
          <dt>{t("date")}</dt>
          <dd>
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "long",
              timeZone: "UTC",
            }).format(DateTime.toDateUtc(order.createdAt))}
          </dd>
        </div>
        <div>
          <dt>{t("store")}</dt>
          <dd>{order.storeKey ?? t("unattributed")}</dd>
        </div>
        {(["payment", "fulfillment", "delivery", "cancellation"] as const).map(
          (key) => (
            <div key={key}>
              <dt>{t(key)}</dt>
              <dd>{t(`status.${order.status[key]}`)}</dd>
            </div>
          )
        )}
        {order.purchaseOrderNumber ? (
          <div>
            <dt>{t("purchaseOrder")}</dt>
            <dd>{order.purchaseOrderNumber}</dd>
          </div>
        ) : null}
      </dl>
      <h2 className="mb-3 font-semibold text-xl">{t("items")}</h2>
      <ul className="divide-y rounded-md border">
        {order.lineItems.map((line) => (
          <li className="grid gap-2 p-4 sm:grid-cols-[1fr_auto]" key={line.id}>
            <div>
              <p className="font-medium">{line.name}</p>
              {line.variantLabel ? <p>{line.variantLabel}</p> : null}
              {line.sku ? (
                <p>
                  {t("sku")}: {line.sku}
                </p>
              ) : null}
              <p>
                {t("quantity")}: {line.orderedQuantity}
                {line.currentQuantity !== undefined &&
                line.currentQuantity !== line.orderedQuantity
                  ? ` · ${t("currentQuantity")}: ${line.currentQuantity}`
                  : ""}
              </p>
            </div>
            <div>
              {line.total ? formatOrderMoney(line.total.money, locale) : null}
              {!line.total && line.unitPrice
                ? `${formatOrderMoney(line.unitPrice, locale)} ${t("each")}`
                : null}
            </div>
          </li>
        ))}
      </ul>
      <dl className="my-6 grid gap-2">
        {(
          [
            "subtotal",
            "shipping",
            "tax",
            "discounts",
            "refunded",
            "outstanding",
          ] as const
        ).map((key) => {
          const amount = order.amounts[key];
          if (!amount) {
            return null;
          }
          return (
            <div className="flex justify-between gap-4" key={key}>
              <dt>{t(key)}</dt>
              <dd>
                {formatOrderMoney(
                  "money" in amount ? amount.money : amount,
                  locale
                )}
              </dd>
            </div>
          );
        })}
        <div className="flex justify-between gap-4 border-t pt-3 font-semibold">
          <dt>{t("total")}</dt>
          <dd>{formatOrderMoney(order.total.money, locale)}</dd>
        </div>
      </dl>
      <div className="my-6 grid gap-6 sm:grid-cols-2">
        {order.shippingAddress ? (
          <section>
            <h2 className="mb-2 font-semibold">{t("shippingAddress")}</h2>
            <Address value={order.shippingAddress} />
          </section>
        ) : null}
        {order.billingAddress ? (
          <section>
            <h2 className="mb-2 font-semibold">{t("billingAddress")}</h2>
            <Address value={order.billingAddress} />
          </section>
        ) : null}
      </div>
      {order.fulfillments.length ? (
        <section>
          <h2 className="mb-3 font-semibold text-xl">{t("shipments")}</h2>
          <ul className="grid gap-3">
            {order.fulfillments.map((shipment) => (
              <li className="rounded-md border p-4" key={shipment.id}>
                <p>
                  {t(`status.${shipment.status}`)} ·{" "}
                  {t(`status.${shipment.deliveryStatus}`)}
                </p>
                <ul>
                  {shipment.lineItems.map((item, index) => (
                    <li key={`${item.lineItemId}:${index}`}>
                      {order.lineItems.find(
                        (line) => line.id === item.lineItemId
                      )?.name ?? item.lineItemId}{" "}
                      × {item.quantity}
                    </li>
                  ))}
                </ul>
                {shipment.tracking.map((tracking, index) => (
                  <p key={`${tracking.number}:${index}`}>
                    {tracking.carrier}{" "}
                    {tracking.url ? (
                      <a
                        className="underline"
                        href={tracking.url}
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        {tracking.number ?? t("track")}
                      </a>
                    ) : (
                      tracking.number
                    )}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </DetailArea>
  );
}

export const OrderListingPage = async ({
  locale,
  searchParams,
  load,
}: {
  readonly locale: Locale;
  readonly searchParams: OrderSearchParams;
  readonly load: (
    input: ListOrdersInput
  ) => Promise<OrderPageResult<OrderPage>>;
}) => {
  await connection();
  const parsed = orderHistoryInput(CommerceLocale.make(locale), searchParams);
  if (Option.isNone(parsed)) {
    const t = await historyMessages(locale);
    return <ReadFailure locale={locale} reason="invalidFilter" t={t} />;
  }
  const input = parsed.value;
  const result = await load(input);
  const t = await historyMessages(locale);
  return (
    <OrderListingView locale={locale} input={input} result={result} t={t} />
  );
};

export const OrderDetailPage = async ({
  locale,
  orderId,
  searchParams,
  load,
}: {
  readonly locale: Locale;
  readonly orderId: string;
  readonly searchParams: OrderSearchParams;
  readonly load: (
    input: FindOrderDetailInput
  ) => Promise<OrderPageResult<Option.Option<OrderDetail>>>;
}) => {
  await connection();
  const history = orderHistoryInput(CommerceLocale.make(locale), searchParams);
  if (Option.isNone(history)) {
    notFound();
  }
  const input = Schema.decodeUnknownSync(FindOrderDetailInput)({
    id: orderId,
    locale,
    stores: history.value.stores,
  });
  const result = await load(input);
  const t = await historyMessages(locale);
  return (
    <OrderDetailView
      locale={locale}
      input={input}
      result={result}
      t={t}
      history={history.value}
    />
  );
};
