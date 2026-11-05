"use client";

import Avatar from "@commercetools-uikit/avatar";
import {
  AngleLeftIcon,
  AngleRightIcon,
  CodeViewIcon,
  ExternalLinkIcon,
  HomeIcon,
  PluginIcon,
} from "@commercetools-uikit/icons";
import SelectInput from "@commercetools-uikit/select-input";
import Spacings from "@commercetools-uikit/spacings";
import Text from "@commercetools-uikit/text";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { useApplicationContext } from "../lib/context";
import { features } from "../lib/features";
import { applicationPath } from "../lib/routing";

import "./layout.css";

// Presentational ports of App Kit's ShellLayout and main-page containers.
// See UI-LICENSE and README for upstream sources. Authentication and routing
// belong to our Next host; these components do not require App Kit's runtime.
export function ShellLayout({ children }: { children: React.ReactNode }) {
  const { authentication, environment, project, user } =
    useApplicationContext();
  const pathname = usePathname();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const base = applicationPath(project.key, environment.entryPointUriPath);
  const items = [
    { href: base, icon: HomeIcon, label: "Overview" },
    {
      href: `${base}/graphql`,
      icon: CodeViewIcon,
      label: "GraphQL connection",
    },
    ...features.flatMap((feature) =>
      feature.navigation.map(({ screen, ...navigation }) => ({
        ...navigation,
        href: applicationPath(
          project.key,
          environment.entryPointUriPath,
          screen
        ),
      }))
    ),
  ];
  return (
    <div
      className="mc-shell"
      data-navigation={isCollapsed ? "collapsed" : "expanded"}
    >
      <aside className="mc-sidebar">
        <div className="mc-brand">
          <PluginIcon size="big" color="surface" />
          {!isCollapsed && <span>Merchant Center</span>}
        </div>
        <nav aria-label="Commerce administration" className="mc-navigation">
          <ul>
            {items.map(({ href, label, icon: Icon }) => (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={pathname === href ? "page" : undefined}
                  aria-label={label}
                  title={isCollapsed ? label : undefined}
                >
                  <Icon size="big" color="surface" />
                  {!isCollapsed && <span>{label}</span>}
                </Link>
              </li>
            ))}
          </ul>
          <a
            className="mc-back-link"
            href={`${environment.merchantCenterOrigin}/${encodeURIComponent(project.key)}/dashboard`}
            aria-label="Back to Merchant Center"
            title={isCollapsed ? "Back to Merchant Center" : undefined}
          >
            <ExternalLinkIcon size="big" color="surface" />
            {!isCollapsed && <span>Back to Merchant Center</span>}
          </a>
        </nav>
        <div className="mc-navigation-footer">
          <button
            type="button"
            className="mc-navigation-toggle"
            aria-label={isCollapsed ? "Expand menu" : "Collapse menu"}
            aria-expanded={!isCollapsed}
            onClick={() => {
              setIsCollapsed(!isCollapsed);
            }}
          >
            {isCollapsed ? (
              <AngleRightIcon color="surface" />
            ) : (
              <AngleLeftIcon color="surface" />
            )}
          </button>
        </div>
      </aside>
      <header className="mc-app-bar">
        <SelectInput
          aria-label="Projects"
          appearance="quiet"
          horizontalConstraint="auto"
          value={project.key}
          options={user.projects.results.map((available) => ({
            label: available.name,
            value: available.key,
          }))}
          onChange={(event) => {
            const selected = user.projects.results.find(
              (available) => available.key === event.target.value
            )?.key;
            if (!selected || selected === project.key) {
              return;
            }
            authentication.clear();
            window.location.assign(
              applicationPath(selected, environment.entryPointUriPath)
            );
          }}
        />
        <Spacings.Inline alignItems="center" scale="s">
          <Text.Detail tone="secondary">
            {user.firstName} {user.lastName}
          </Text.Detail>
          <Avatar
            firstName={user.firstName ?? undefined}
            lastName={user.lastName ?? undefined}
            gravatarHash=""
            size="s"
          />
        </Spacings.Inline>
      </header>
      <main id="main-content" className="mc-main">
        {children}
      </main>
    </div>
  );
}

export function MainPage({
  title,
  subtitle,
  children,
  controls,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  controls?: React.ReactNode;
}) {
  return (
    <div className="mc-page">
      <div className="mc-page-header">
        <Spacings.Stack scale="m">
          <Spacings.Stack scale="s">
            <Text.Headline as="h1">{title}</Text.Headline>
            {subtitle && <Text.Body tone="secondary">{subtitle}</Text.Body>}
          </Spacings.Stack>
          {controls !== undefined && (
            <Spacings.Inline justifyContent="flex-end">
              {controls}
            </Spacings.Inline>
          )}
        </Spacings.Stack>
      </div>
      <div className="mc-page-content">{children}</div>
    </div>
  );
}

export function PageContentWide({ children }: { children: React.ReactNode }) {
  return (
    <div className="mc-content-wide">
      <section>{children}</section>
    </div>
  );
}
