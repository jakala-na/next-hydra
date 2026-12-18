"use client";

import posthogClient from "posthog-js";
import { PostHogProvider as PostHogProviderRaw } from "posthog-js/react";
import type { ReactNode } from "react";
import { useEffect } from "react";

import { keys } from "../keys";

type PostHogProviderProps = {
  readonly children: ReactNode;
};

// oxlint-disable-next-line typescript/promise-function-async -- Children can be a promise, but a client component cannot be async.
export const PostHogProvider = (
  properties: Omit<PostHogProviderProps, "client">
) => {
  const { NEXT_PUBLIC_POSTHOG_HOST: host, NEXT_PUBLIC_POSTHOG_KEY: key } =
    keys();
  useEffect(() => {
    if (!key || !host) {
      return;
    }
    posthogClient.init(key, {
      api_host: "/ingest",
      // Overrides the `capture_pageview` setting.
      capture_pageleave: true,
      // Page views are captured manually.
      capture_pageview: false,
      person_profiles: "identified_only",
      ui_host: host,
    });
  }, [host, key]);

  if (!key || !host) {
    return properties.children;
  }

  return <PostHogProviderRaw client={posthogClient} {...properties} />;
};

export { usePostHog as useAnalytics } from "posthog-js/react";
