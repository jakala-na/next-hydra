"use client";

import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import type { ComponentProps } from "react";

const PAGE_PATH = /^\/(?![/\\]|(?:api|_next|_static|sites|media)(?:[/?#]|$))/u;
const FILE_PATH = /\/[^/]+\.[a-z0-9]{1,8}$/iu;

type MenuLinkProps = ComponentProps<"a"> & { href: string };

/** CMS URLs already carry their locale. Preserve that path on soft navigation. */
export function menuDestination(href: string, intent?: string) {
  if (!PAGE_PATH.test(href) || FILE_PATH.test(href.split(/[?#]/u)[0] ?? "")) {
    return;
  }
  // SAFETY: Local CMS page paths are served by the catch-all route.
  return { href: href as Route, prefetch: intent === href };
}

export function MenuLink({
  children,
  href,
  onFocus,
  onPointerEnter,
  ...props
}: MenuLinkProps) {
  const [intent, setIntent] = useState<string>();
  const destination = menuDestination(href, intent);
  if (
    !destination ||
    props.download !== undefined ||
    (props.target !== undefined && props.target !== "_self")
  ) {
    return (
      <a
        {...props}
        href={href}
        onFocus={onFocus}
        onPointerEnter={onPointerEnter}
      >
        {children}
      </a>
    );
  }

  return (
    <Link
      {...props}
      {...destination}
      onFocus={(event) => {
        setIntent(href);
        onFocus?.(event);
      }}
      onPointerEnter={(event) => {
        setIntent(href);
        onPointerEnter?.(event);
      }}
    >
      {children}
    </Link>
  );
}
