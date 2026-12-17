"use client";

import { useCopyButton } from "fumadocs-ui/utils/use-copy-button";
import {
  Check,
  ChevronDown,
  Copy,
  Folder,
  FolderOpen,
  Minus,
  Terminal,
} from "lucide-react";
import { useId, useState } from "react";

import { Algolia } from "@/components/assets/algolia";
import { Clerk } from "@/components/assets/clerk";
import { Commercetools } from "@/components/assets/commercetools";
import { Contentstack } from "@/components/assets/contentstack";
import { Drupal } from "@/components/assets/drupal";
import { Nextjs } from "@/components/assets/nextjs";
import { Shopify } from "@/components/assets/shopify";
import { WorkOS } from "@/components/assets/workos";

import styles from "./stack-explorer.module.css";

const providers = {
  algolia: { Icon: Algolia, label: "Algolia" },
  clerk: { Icon: Clerk, label: "Clerk" },
  commercetools: { Icon: Commercetools, label: "commercetools" },
  contentstack: { Icon: Contentstack, label: "Contentstack" },
  drupal: { Icon: Drupal, label: "Drupal" },
  none: { Icon: Minus, label: "None" },
  shopify: { Icon: Shopify, label: "Shopify Plus" },
  workos: { Icon: WorkOS, label: "WorkOS" },
};

const slots = {
  auth: { label: "Auth", options: ["clerk", "workos", "none"] },
  cms: { label: "CMS", options: ["drupal", "contentstack"] },
  commerce: {
    label: "Commerce",
    options: ["shopify", "commercetools", "none"],
  },
  search: { label: "Search", options: ["algolia", "none"] },
} as const;

type Slot = keyof typeof slots;
type Stack = { [K in Slot]: (typeof slots)[K]["options"][number] };
const layers = ["cms", "search", "auth", "commerce"] as const;
const projects = { b2b: "B2B store", b2c: "B2C store", site: "Content site" };
type Project = keyof typeof projects;

function createCommand(stack: Stack, project: Project, dryRun: boolean) {
  const args = layers.map((slot) =>
    stack[slot] === "none" ? `--without ${slot}` : `--${slot} ${stack[slot]}`
  );
  if (project !== "site") {
    args.push(
      `--recipe commerce.purchasing=${project}`,
      `--recipe commerce.checkout=${stack.commerce === "shopify" ? "hosted" : "custom"}`
    );
    if (project === "b2b") {
      args.push("--recipe administration.host=admin");
    }
  }
  return [
    "pnpm create next-hydra@latest my-app",
    ...args,
    dryRun ? "--yes --dry-run" : "--yes",
  ].join(" \\\n  ");
}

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
          <path d="m60 62 22 11h17l21 10m-35-33 25 12m130 0-22 11h-17l-21 10m35-33-25 12M88 103l19-10h13m92 10-19-10h-13M130 29l20 10 20-10m-40 94 20-10 20 10" />
          <path
            strokeWidth="3"
            strokeLinecap="round"
            d="m34 98 5 2.5m5 2.5 5 2.5m5 2.5 5 2.5m172 5 39-19"
          />
          <path d="M150 147v15" />
        </g>
      </svg>
      {provider !== "none" && (
        <span className={styles.mark}>
          <Icon />
        </span>
      )}
    </div>
  );
}

function RepoTree({ stack, project }: { stack: Stack; project: Project }) {
  const folders = {
    apps: [
      "web",
      "cli",
      ...(stack.cms === "drupal" ? ["drupal"] : []),
      ...(project === "b2b" ? ["api", "admin"] : []),
    ],
    packages: [
      "design-system",
      `cms-${stack.cms}`,
      ...(stack.search === "none" ? [] : ["search", "search-algolia"]),
      ...(stack.auth === "none" ? [] : [`auth-${stack.auth}`]),
      ...(project === "site"
        ? []
        : [
            "commerce-core",
            `commerce-${stack.commerce}`,
            `commerce-${project}`,
          ]),
    ],
  };
  return (
    <div className={styles.tree} aria-label="Selected project folders">
      {Object.entries(folders).map(([name, children]) => (
        <div key={name}>
          <strong>
            <FolderOpen size={16} />
            {name}/
          </strong>
          <ul>
            {children.map((folder) => (
              <li
                key={folder}
                data-layer={folder === "drupal" ? "cms" : folder.split("-")[0]}
              >
                <Folder size={14} />
                {folder}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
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

function explain(stack: Stack, project: Project, changed: Slot | "project") {
  if (changed === "cms") {
    return stack.cms === "drupal"
      ? "Switch to Contentstack and watch apps/drupal disappear."
      : "Contentstack hosts the CMS. The adapter stays in your repo.";
  }
  if (changed === "search") {
    if (stack.search === "none") {
      return "Your repo skips the search UI and the Algolia adapter.";
    }
    return project === "site"
      ? "Algolia powers autocomplete and results for your content."
      : "With Algolia, you also get product listings and filters.";
  }
  if (changed === "auth") {
    if (stack.auth === "none") {
      return "Public sites can skip sign-in. Stores need it for customer accounts.";
    }
    return `Your app imports @repo/auth. The CLI points it at auth-${stack.auth}.`;
  }

  if (changed === "project" && project === "b2b") {
    return "Company registration adds an API and an admin app for approvals.";
  }
  if (project === "site") {
    return "A content site ships without cart, checkout or order code.";
  }
  return stack.commerce === "shopify"
    ? "Shopify hosts checkout. The cart and order history live in your app."
    : "This setup puts checkout in your app and uses Stripe for payments.";
}

export function StackExplorer() {
  const [project, setProject] = useState<Project>("site");
  const [stack, setStack] = useState<Stack>({
    auth: "clerk",
    cms: "drupal",
    commerce: "none",
    search: "algolia",
  });
  const [changed, setChanged] = useState<Slot | "project">("cms");
  const [showCommand, setShowCommand] = useState(false);
  const [dryRun, setDryRun] = useState(false);
  const command = createCommand(stack, project, dryRun);
  const commandHint = dryRun
    ? "Preview the setup without writing any files."
    : "Create my-app and install its dependencies.";

  function selectProject(next: Project, commerce = stack.commerce) {
    setProject(next);
    setChanged("project");
    const updated = { ...stack, commerce };
    if (next === "site") {
      updated.commerce = "none";
    } else {
      if (updated.commerce === "none") {
        updated.commerce = next === "b2b" ? "commercetools" : "shopify";
      }
      if (updated.auth === "none") {
        updated.auth = next === "b2b" ? "workos" : "clerk";
      }
    }
    setStack(updated);
  }

  function selectProvider(slot: Slot, value: string) {
    if (slot === "commerce") {
      if (value === "none") {
        selectProject("site");
      } else if (value === "shopify" || value === "commercetools") {
        selectProject(project === "site" ? "b2c" : project, value);
        setChanged("commerce");
      }
    } else {
      setChanged(slot);
      setStack({ ...stack, [slot]: value });
    }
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
              selectProject(key);
            }}
          >
            {projects[key]}
          </button>
        ))}
      </fieldset>
      <div className={styles.panel}>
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
                            slot === "auth" &&
                            project !== "site" &&
                            option === "none"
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
        <div className={styles.output}>
          <fieldset className={styles.views} aria-label="Project preview">
            <button
              type="button"
              aria-pressed={!showCommand}
              onClick={() => {
                setShowCommand(false);
              }}
            >
              <FolderOpen size={16} />
              Repo preview
            </button>
            <button
              type="button"
              aria-pressed={showCommand}
              onClick={() => {
                setShowCommand(true);
              }}
            >
              <Terminal size={16} />
              Command
            </button>
          </fieldset>
          <div aria-live="polite" className={styles.preview}>
            {showCommand ? (
              <pre>{command}</pre>
            ) : (
              <RepoTree stack={stack} project={project} />
            )}
          </div>
          <div className={styles.caption}>
            {showCommand && (
              <label className="mb-2 flex w-fit cursor-pointer items-center gap-2 font-medium text-fd-foreground">
                <input
                  type="checkbox"
                  className="size-4 cursor-pointer accent-fd-primary"
                  checked={dryRun}
                  onChange={(event) => {
                    setDryRun(event.target.checked);
                  }}
                />
                Dry run
              </label>
            )}
            <output>
              {showCommand ? commandHint : explain(stack, project, changed)}
            </output>
          </div>
          <CopyCommand key={command} command={command} dryRun={dryRun} />
        </div>
      </div>
    </div>
  );
}
