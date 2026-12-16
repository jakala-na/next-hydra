import { existsSync } from "node:fs";
import { appendFile, readFile, writeFile } from "node:fs/promises";

import { Schema } from "effect";
import { getStepMetadata, RetryableError } from "workflow";

import { OrderLifecycleState, OrderNotice } from "../../domain/order-lifecycle";
import { runOrderWorkflow } from "../workflow";
import type { PreparedOrderEmail } from "../workflow-steps";

const decodeNotice = Schema.decodeSync(Schema.toCodecJson(OrderNotice));

export const StateFile = Schema.fromJsonString(
  Schema.Struct({
    ...OrderLifecycleState.fields,
    failEmailSends: Schema.Boolean,
    settleImmediately: Schema.Boolean,
  })
);

// Kept apart from the Order file so a test update cannot overwrite a settlement.
const settlementFile = (id: string) => `${id}.settled`;

export async function readState(id: string) {
  const order = Schema.decodeSync(StateFile)(await readFile(id, "utf-8"));
  return {
    ...order,
    paymentSettled: order.paymentSettled || existsSync(settlementFile(id)),
  };
}

async function readOrder(id: string) {
  "use step";
  return await readState(id);
}

async function settleImmediatePayment(id: string) {
  "use step";
  const order = await readState(id);
  if (order.settleImmediately) {
    await writeFile(settlementFile(id), "");
  }
  await appendFile(`${id}.trace`, "settle\n");
  return {
    ...order,
    paymentSettled: order.paymentSettled || order.settleImmediately,
  };
}

async function prepareEmail(id: string): Promise<PreparedOrderEmail> {
  "use step";
  const order = await readState(id);
  return {
    notice: {
      fulfillments: [],
      id,
      lineItems: [],
      locale: "en-US",
      purchasingMode: "b2b",
      total: { amount: "15", currencyCode: "USD" },
    },
    preparedAt: Date.parse(order.createdAt),
  };
}

async function sendConfirmation(email: PreparedOrderEmail) {
  "use step";
  const { id } = decodeNotice(email.notice);
  await appendFile(`${id}.trace`, "confirmation\n");
  const { failEmailSends } = await readState(id);
  if (failEmailSends) {
    throw new RetryableError("Simulated confirmation failure", {
      retryAfter: "10ms",
    });
  }
}
sendConfirmation.maxRetries = 1;

async function sendShipmentNotice(email: PreparedOrderEmail) {
  "use step";
  const { id } = decodeNotice(email.notice);
  await appendFile(`${id}.trace`, "shipment\n");
  const { failEmailSends } = await readState(id);
  if (failEmailSends) {
    throw new RetryableError("Simulated shipment notice failure", {
      retryAfter: "10ms",
    });
  }
}
sendShipmentNotice.maxRetries = 1;

async function closeOrder(id: string) {
  "use step";
  await appendFile(`${id}.trace`, "close\n");
  if (getStepMetadata().attempt === 1) {
    throw new RetryableError("Simulated close failure", { retryAfter: "10ms" });
  }
  return { ...(await readState(id)), closed: true };
}

export async function orderWorkflowFixture(id: string) {
  "use workflow";
  return await runOrderWorkflow(id, {
    closeOrder,
    prepareEmail,
    readOrder,
    sendConfirmation,
    sendShipmentNotice,
    settleImmediatePayment,
  });
}
