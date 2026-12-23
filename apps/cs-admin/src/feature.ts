import type ContentstackAppSDK from "@contentstack/app-sdk";
import type { ComponentType } from "react";

export type AppSDK = Awaited<ReturnType<typeof ContentstackAppSDK.init>>;

export interface AdminFeature {
  readonly id: string;
  readonly label: string;
  readonly Screen: ComponentType<{ sdk: AppSDK }>;
}
