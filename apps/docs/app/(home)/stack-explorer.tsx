"use client";

import { useCopyButton } from "fumadocs-ui/utils/use-copy-button";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  Folder,
  FolderOpen,
  Layers,
  Link2,
  Minus,
  PanelsTopLeft,
  Puzzle,
  Terminal,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useId, useState } from "react";

import { Algolia } from "@/components/assets/algolia";
import { Clerk } from "@/components/assets/clerk";
import { Commercetools } from "@/components/assets/commercetools";
import { Contentstack } from "@/components/assets/contentstack";
import { Drupal } from "@/components/assets/drupal";
import { Nextjs } from "@/components/assets/nextjs";
import { Shopify } from "@/components/assets/shopify";
import { WorkOS } from "@/components/assets/workos";

import {
  addOnChoices,
  configure,
  createCommand,
  layers,
  projects,
  readConfiguration,
  resolveStack,
  slots,
  stackUrl,
  supportsSearch,
} from "./stack-configuration";
import type { Configuration, Slot } from "./stack-configuration";

import styles from "./stack-explorer.module.css";

const providers = {
  algolia: { Icon: Algolia, label: "Algolia" },
  clerk: { Icon: Clerk, label: "Clerk" },
  commercetools: { Icon: Commercetools, label: "commercetools" },
  contentful: { Icon: FileText, label: "Contentful" },
  contentstack: { Icon: Contentstack, label: "Contentstack" },
  drupal: { Icon: Drupal, label: "Drupal" },
  none: { Icon: Minus, label: "None" },
  payload: { Icon: PanelsTopLeft, label: "Payload" },
  shopify: { Icon: Shopify, label: "Shopify Plus" },
  workos: { Icon: WorkOS, label: "WorkOS" },
};

function Plate({ provider }: { provider: keyof typeof providers | "next" }) {
  const finish = useId();
  const Icon = provider === "next" ? Nextjs : providers[provider].Icon;
  const surface =
    "M16 69 142 7q8-4 16 0l126 62q16 7 0 14l-126 62q-8 4-16 0L16 83q-16-7 0-14Z";
  return (
    <div className={styles.plate} aria-hidden="true">
      <svg
        viewBox="0 0 300 172"
        preserveAspectRatio="none"
        fill="none"
        stroke="currentColor"
        strokeLinejoin="round"
      >
        <defs>
          <linearGradient id={finish} x2="0.85" y2="1">
            <stop stopColor="var(--tone)" stopOpacity=".32" />
            <stop offset=".54" stopColor="var(--tone)" stopOpacity=".04" />
            <stop offset="1" stopColor="var(--tone)" stopOpacity=".23" />
          </linearGradient>
        </defs>
        <path
          className={styles.edge}
          d="M8 76v14q0 4 8 8l126 62q8 4 16 0l126-62q8-4 8-8V76"
        />
        <path className={styles.face} d={surface} />
        {provider !== "none" && <path d={surface} fill={`url(#${finish})`} />}
        <g className={styles.traces}>
          <path d="M33 76 150 18 267 76 150 134Z" opacity=".5" />
          <path d="M60 62 82 73h10l11 5M85 50l23 11M240 62l-22 11h-10l-11 5M215 50l-23 11M88 103l19-10h8m97 10-19-10h-8M130 29l20 10 20-10m-40 94 20-10 20 10" />
          <path
            strokeWidth="3"
            strokeLinecap="round"
            d="m34 98 5 2.5m5 2.5 5 2.5m5 2.5 5 2.5m172 5 39-19"
          />
          <path d="M150 147v15" />
        </g>
        {provider !== "none" && (
          // Each axis follows a face edge (126 across, 62 up or down).
          <g transform="matrix(1.26 -0.62 1.26 0.62 150 76)" stroke="none">
            <Icon x="-18" y="-18" width="36" height="36" />
          </g>
        )}
      </svg>
    </div>
  );
}

function RouteList({ paths }: { paths: string[] }) {
  const [previous, setPrevious] = useState(paths);
  const removed = previous.filter((path) => !paths.includes(path));
  // Keep departing rows just long enough for the collapse transition.
  useEffect(() => {
    if (previous === paths) {
      return;
    }
    const timer = window.setTimeout(() => {
      setPrevious(paths);
    }, 200);
    return () => {
      window.clearTimeout(timer);
    };
  }, [paths, previous]);

  const rows = removed.length ? [...paths, ...removed].toSorted() : paths;
  return (
    <ul className={styles.routes}>
      {rows.map((path) => (
        <li
          key={path}
          data-added={!previous.includes(path) || undefined}
          aria-hidden={removed.includes(path) || undefined}
        >
          <span>{path}</span>
        </li>
      ))}
    </ul>
  );
}

function RouteFolder({ name, paths }: { name: string; paths: string[] }) {
  return (
    <details className={styles.routeFolder} open={name === "web"}>
      <summary>
        <ChevronRight className={styles.chevron} size={13} />
        <Folder className={styles.closedIcon} size={14} />
        <FolderOpen className={styles.openIcon} size={14} />
        {name}
        <span key={paths.length} className={styles.routeCount}>
          {paths.length} {paths.length === 1 ? "route" : "routes"}
        </span>
      </summary>
      <RouteList paths={paths} />
    </details>
  );
}

function RepoTree({ config }: { config: Configuration }) {
  const { apps, packages, routes } = resolveStack(config);
  return (
    <div className={styles.tree} aria-label="Selected project folders">
      {Object.entries({ apps, packages }).map(([name, children]) => (
        <div key={name}>
          <strong>
            <FolderOpen size={16} />
            {name}/
          </strong>
          <ul className={styles.folders}>
            {children.map((folder) => {
              const paths =
                name === "apps" &&
                (folder === "web" || folder === "admin" || folder === "api")
                  ? routes[folder]
                  : undefined;
              return (
                <li
                  key={folder}
                  data-layer={
                    folder === "drupal" ? "cms" : folder.split("-")[0]
                  }
                >
                  {paths && paths.length > 0 ? (
                    <RouteFolder name={folder} paths={paths} />
                  ) : (
                    <>
                      <Folder size={14} />
                      {folder}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function CopyLink({ config }: { config: Configuration }) {
  const [copied, copy] = useCopyButton(async () => {
    await navigator.clipboard.writeText(
      stackUrl(config, window.location.href, true)
    );
  });
  return (
    <button type="button" className={styles.share} onClick={copy}>
      {copied ? <Check size={15} /> : <Link2 size={15} />}
      {copied ? "Copied" : "Copy link"}
    </button>
  );
}

function CopyCommand({
  command,
  dryRun,
}: {
  command: string;
  dryRun: boolean;
}) {
  const label = dryRun ? "Copy dry-run command" : "Copy install command";
  const [copied, copy] = useCopyButton(async () => {
    await navigator.clipboard.writeText(command);
  });
  return (
    <button type="button" onClick={copy} className={styles.copy}>
      {copied ? <Check size={15} /> : <Copy size={15} />}
      {copied ? "Copied" : label}
    </button>
  );
}

function AddOns({
  config,
  toggle,
}: {
  config: Configuration;
  toggle: (id: string) => void;
}) {
  return (
    <fieldset className={styles.addOns} aria-label="Available add-ons">
      {addOnChoices(config).map(({ id, label, hint, included }) => (
        <label key={id} className={styles.addOn}>
          <input
            type="checkbox"
            aria-label={label}
            checked={included || config.addOns.includes(id)}
            disabled={included}
            onChange={() => {
              toggle(id);
            }}
          />
          <span>
            <strong>{label}</strong>
            <span>{included ? "Included" : hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function Explorer({ config }: { config: Configuration }) {
  const { stack, project, addOns, showAddOns, showCommand, dryRun } = config;
  const command = createCommand(config);
  const selectedCount = addOns.length;
  function update(patch: Partial<Configuration>) {
    const next = configure({ ...config, ...patch });
    window.history.replaceState(null, "", stackUrl(next, window.location.href));
  }

  function toggle(id: string) {
    update({
      addOns: addOns.includes(id)
        ? addOns.filter((item) => item !== id)
        : [...addOns, id],
    });
  }

  function selectProvider(slot: Slot, value: string) {
    let next = project;
    if (slot === "commerce") {
      if (value === "none") {
        next = "site";
      } else if (project === "site") {
        next = "b2c";
      }
    }
    update({ project: next, stack: { ...stack, [slot]: value } });
  }

  return (
    <div className={styles.explorer}>
      <fieldset className={styles.projects} aria-label="Project type">
        {(["site", "b2c", "b2b"] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={project === key}
            onClick={() => {
              update({ project: key });
            }}
          >
            {projects[key]}
          </button>
        ))}
      </fieldset>
      <div className={styles.panel}>
        <div className={styles.editor}>
          <fieldset className={styles.views} aria-label="Configure your stack">
            <button
              type="button"
              aria-pressed={!showAddOns}
              onClick={() => {
                update({ showAddOns: false });
              }}
            >
              <Layers size={16} /> Providers
            </button>
            <button
              type="button"
              aria-pressed={showAddOns}
              onClick={() => {
                update({ showAddOns: true });
              }}
            >
              <Puzzle size={16} /> Add-ons{" "}
              {selectedCount > 0 && (
                <span className={styles.count}>{selectedCount}</span>
              )}
            </button>
          </fieldset>
          {showAddOns ? (
            <AddOns config={config} toggle={toggle} />
          ) : (
            <div className={styles.diagram}>
              {[...layers, "next" as const].map((slot) => {
                const provider = slot === "next" ? "next" : stack[slot];
                return (
                  <div
                    key={slot}
                    data-layer={slot}
                    data-off={provider === "none"}
                    className={styles.row}
                  >
                    <Plate key={provider} provider={provider} />
                    <span className={styles.wire} aria-hidden="true" />
                    {slot === "next" ? (
                      <div className={styles.base}>
                        <Nextjs aria-hidden="true" />
                        Next.js
                      </div>
                    ) : (
                      <label className={styles.choice}>
                        <span>{slots[slot].label}</span>
                        <select
                          aria-label={slots[slot].label}
                          value={provider}
                          onChange={(event) => {
                            selectProvider(slot, event.target.value);
                          }}
                        >
                          {slots[slot].options.map((option) => (
                            <option
                              key={option}
                              value={option}
                              disabled={
                                (slot === "auth" &&
                                  project !== "site" &&
                                  option === "none") ||
                                (slot === "search" &&
                                  option === "algolia" &&
                                  !supportsSearch(stack, project, option))
                              }
                            >
                              {providers[option].label}
                            </option>
                          ))}
                        </select>
                        <ChevronDown size={15} aria-hidden="true" />
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <div className={styles.output}>
          <fieldset className={styles.views} aria-label="Project preview">
            <button
              type="button"
              aria-pressed={!showCommand}
              onClick={() => {
                update({ showCommand: false });
              }}
            >
              <FolderOpen size={16} />
              Repo preview
            </button>
            <button
              type="button"
              aria-pressed={showCommand}
              onClick={() => {
                update({ showCommand: true });
              }}
            >
              <Terminal size={16} />
              Command
            </button>
          </fieldset>
          <div aria-live="polite" className={styles.preview}>
            {showCommand ? <pre>{command}</pre> : <RepoTree config={config} />}
          </div>
          {showCommand && (
            <label className={styles.dryRun}>
              <input
                type="checkbox"
                className="size-4 cursor-pointer accent-fd-primary"
                checked={dryRun}
                onChange={(event) => {
                  update({ dryRun: event.target.checked });
                }}
              />
              Dry run
            </label>
          )}
          <div className={styles.actions}>
            <CopyCommand key={command} command={command} dryRun={dryRun} />
            <CopyLink key={JSON.stringify(config)} config={config} />
          </div>
        </div>
      </div>
    </div>
  );
}

function LinkedExplorer() {
  const params = useSearchParams();
  return <Explorer config={readConfiguration(params)} />;
}

export function StackExplorer() {
  return (
    <Suspense
      fallback={<Explorer config={readConfiguration(new URLSearchParams())} />}
    >
      <LinkedExplorer />
    </Suspense>
  );
}
