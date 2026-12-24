import { locales } from "@repo/i18n/config";

export function contentPath(slug: string, locale: string): string {
  if (!locales.some((candidate) => candidate === locale)) {
    throw new Error("Unsupported content locale");
  }
  if (!/^[a-z0-9]+(?:[-/][a-z0-9]+)*$/u.test(slug)) {
    throw new Error("Content slug must be a relative lowercase path");
  }
  if (["api", "cms"].includes(slug.split("/")[0] ?? "")) {
    throw new Error("Content slug conflicts with an application route");
  }
  const path = slug === "home" ? "/" : `/${slug}`;
  return locale === "en-US" ? path : `/${locale}${path === "/" ? "" : path}`;
}

export const contentTag = "payload:content";
