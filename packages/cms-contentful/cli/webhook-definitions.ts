import { searchIndexWebhook } from "../search/webhook";
import { invalidateWebhook } from "./invalidate-webhook";

export const webhookDefinitions = [invalidateWebhook, searchIndexWebhook];
