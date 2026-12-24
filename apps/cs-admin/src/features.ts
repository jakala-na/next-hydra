import { cacheFeature } from "./cache/feature";
import type { AdminFeature } from "./feature";

export const features: readonly AdminFeature[] = [cacheFeature];
