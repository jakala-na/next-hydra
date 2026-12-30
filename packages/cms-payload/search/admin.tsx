"use client";

import {
  Button,
  ChevronIcon,
  CheckboxInput,
  CheckIcon,
  Chip,
  ConfirmationModal,
  NavGroup,
  Pagination,
  Tabs,
  Table,
  usePathname,
  Drawer,
  Link,
  RefreshIcon,
  SearchInput,
  toast,
  useAuth,
  useConfig,
  useDrawerSlug,
  useLocale,
  useModal,
  usePayloadAPI,
} from "@payloadcms/ui";
import { defaultLocale } from "@repo/i18n/config";
import type { Column } from "payload";
import { useState } from "react";
import type { ReactNode } from "react";
import { z } from "zod";

import type { User } from "../payload-types";

import "./admin.css";

const item = z.object({
  document_id: z.number(),
  title: z.string().nullable(),
  slug: z.string().nullable(),
  kind: z.string().nullable(),
  locale: z.string(),
  status: z.enum(["indexed", "pending", "failed"]),
  indexed_at: z.string().nullable(),
  last_error: z.string().nullable(),
});
const summarySchema = z.object({
  index: z.string(),
  pages: z.number(),
  indexed: z.number(),
  pending: z.number(),
  failed: z.number(),
  last_indexed: z.string().nullable(),
});
const statusSchema = summarySchema.extend({
  page: z.number(),
  limit: z.number(),
  total: z.number(),
  items: z.array(item),
});
type RecordStatus = z.infer<typeof item>;
type Summary = z.infer<typeof summarySchema>;

const labels = { indexed: "Indexed", pending: "Pending", failed: "Failed" };
const variants = {
  indexed: "success",
  pending: "warning",
  failed: "danger",
} as const;
function editLink(admin: string, id: number, locale: string) {
  return `${admin}/collections/pages/${id}?locale=${encodeURIComponent(locale)}`;
}

function time(value: string) {
  return new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function groupPages(items: RecordStatus[], locale: string, admin: string) {
  const groups = new Map<number, [RecordStatus, ...RecordStatus[]]>();
  for (const row of items) {
    const group = groups.get(row.document_id);
    if (group) {
      group.push(row);
    } else {
      groups.set(row.document_id, [row]);
    }
  }
  return Array.from(groups, ([id, versions]) => {
    let last: string | null = null;
    for (const row of versions) {
      if (row.indexed_at && (!last || row.indexed_at > last)) {
        last = row.indexed_at;
      }
    }
    const primary =
      versions.find((row) => row.locale === locale) ??
      versions.find((row) => row.locale === defaultLocale) ??
      versions[0];
    const state =
      versions.find((row) => row.status === "failed")?.status ??
      versions.find((row) => row.status === "pending")?.status ??
      "indexed";
    const title = primary.kind
      ? primary.title || "Untitled page"
      : `Deleted page #${id}`;
    return {
      id,
      title,
      versions,
      primary,
      state,
      last,
      failure: versions.find((row) => row.last_error)?.last_error,
      href: primary.kind ? editLink(admin, id, primary.locale) : undefined,
    } as const;
  });
}

type Entry = ReturnType<typeof groupPages>[number];
type Filter = RecordStatus["status"] | "all";
const heading = "Search indexing";
const unavailable = "Couldn’t load indexing status. Refresh to try again.";

export function SearchNav() {
  const { user } = useAuth<User>();
  const {
    config: {
      routes: { admin },
    },
  } = useConfig();
  const pathname = usePathname();
  const href = `${admin}/search-index`;
  if (user?.role !== "admin") {
    return null;
  }
  return (
    <NavGroup label="Tools">
      <Link
        className={
          pathname === href ? "nav__link nav__link--selected" : "nav__link"
        }
        href={href}
        aria-current={pathname === href ? "page" : undefined}
        prefetch={false}
      >
        {heading}
      </Link>
    </NavGroup>
  );
}

function Health({ status }: { status: Summary }) {
  if (status.failed) {
    return <Chip variant="danger">{status.failed} failed</Chip>;
  }
  if (status.pending) {
    return <Chip variant="warning">{status.pending} pending</Chip>;
  }
  if (!status.indexed) {
    return <Chip>Empty</Chip>;
  }
  return (
    <Chip variant="success" icon={<CheckIcon size={16} />}>
      Up to date
    </Chip>
  );
}

function Statistics() {
  const {
    config: {
      routes: { admin, api },
    },
  } = useConfig();
  const [result] = usePayloadAPI(`${api}/search-index`, {
    initialParams: { summary: 1 },
  });
  const status = summarySchema.safeParse(result.data).data;
  return (
    <Link
      href={`${admin}/search-index`}
      prefetch={false}
      className="card index-widget"
    >
      <strong>{heading}</strong>
      {status ? (
        <>
          <Health status={status} />
          <span>
            {status.indexed} indexed · {status.pending} pending ·{" "}
            {status.failed} failed
          </span>
          {status.last_indexed && (
            <span>Last indexed {time(status.last_indexed)}</span>
          )}
        </>
      ) : (
        <span>{result.isLoading ? "Loading…" : "Status unavailable"}</span>
      )}
      <ChevronIcon direction="right" size={16} />
    </Link>
  );
}
export function SearchAdmin() {
  const { user } = useAuth<User>();
  return user?.role === "admin" ? <Statistics /> : null;
}

function Details({
  entry,
  admin,
  api,
}: {
  entry: Entry;
  admin: string;
  api: string;
}) {
  const [locale, setLocale] = useState(
    entry.versions.find((row) => row.status === "failed")?.locale ??
      entry.primary.locale
  );
  const current =
    entry.versions.find((row) => row.locale === locale) ?? entry.primary;
  return (
    <div className="index-detail">
      <h3>{current.title || entry.title}</h3>
      {entry.primary.slug && <span>/{entry.primary.slug}</span>}
      <Tabs
        tabs={entry.versions.map((row) => ({
          value: row.locale,
          label: row.locale,
        }))}
        onChange={setLocale}
        value={current.locale}
      />
      <div className="index-line">
        <Chip variant={variants[current.status]}>{labels[current.status]}</Chip>
        <span>
          {current.indexed_at
            ? `Last indexed ${time(current.indexed_at)}`
            : "Never indexed"}
        </span>
        {entry.href && (
          <Button
            margin={false}
            buttonStyle="secondary"
            el="link"
            to={editLink(admin, entry.id, current.locale)}
          >
            Edit page
          </Button>
        )}
      </div>
      {current.last_error && <p role="alert">{current.last_error}</p>}
      {entry.href ? (
        <>
          <h4>Search result preview</h4>
          <span>From the current published page in {current.locale}</span>
          {/* oxlint-disable-next-line react/iframe-missing-sandbox -- This trusted, same-origin Next route renders our own storefront and uses its fonts and RSC requests. */}
          <iframe
            key={current.locale}
            title="Search result preview"
            src={`${api}/search-card?id=${entry.id}&locale=${encodeURIComponent(current.locale)}`}
          />
        </>
      ) : (
        <p>Deleted from Payload. Retry indexing to remove the search result.</p>
      )}
    </div>
  );
}

function column(
  accessor: string,
  Heading: ReactNode,
  renderedCells: ReactNode[]
): Column {
  return {
    accessor,
    active: true,
    field: { name: accessor, type: "text" },
    Heading,
    renderedCells,
  };
}

function EntryTable({
  pages,
  selected,
  onSelect,
  onOpen,
  onReindex,
  busy,
}: {
  pages: Entry[];
  selected: number[];
  onSelect: (ids: number[]) => void;
  onOpen: (entry: Entry) => void;
  onReindex: (id: number) => void;
  busy: boolean;
}) {
  const all = selected.length === pages.length;
  const columns = [
    column(
      "_select",
      <CheckboxInput
        aria-label="Select all on this page"
        checked={all}
        partialChecked={!all && selected.length > 0}
        readOnly={busy}
        onToggle={() => {
          onSelect(all ? [] : pages.map((p) => p.id));
        }}
      />,
      pages.map(({ id, title }) => (
        <CheckboxInput
          key={id}
          aria-label={`Select ${title}`}
          checked={selected.includes(id)}
          readOnly={busy}
          onToggle={() => {
            onSelect(
              selected.includes(id)
                ? selected.filter((key) => key !== id)
                : [...selected, id]
            );
          }}
        />
      ))
    ),
    column(
      "title",
      "Page",
      pages.map((entry) => (
        <div key={entry.id}>
          <button
            type="button"
            className="index-title"
            onClick={() => {
              onOpen(entry);
            }}
          >
            {entry.title}
          </button>
          <small>
            {entry.primary.kind === "article" ? "Article" : "Page"}
            {entry.primary.slug &&
              pages.some((p) => p.title === entry.title && p.id !== entry.id) &&
              ` · /${entry.primary.slug}`}
          </small>
          {entry.failure && (
            <small className="index-error">{entry.failure}</small>
          )}
        </div>
      ))
    ),
    column(
      "status",
      "Status",
      pages.map(({ id, state }) => (
        <Chip key={id} variant={variants[state]}>
          {labels[state]}
        </Chip>
      ))
    ),
    column(
      "locales",
      "Locales",
      pages.map(({ versions, id }) => (
        <div key={id} className="index-locales">
          {versions.map((row) => (
            <span
              key={row.locale}
              data-status={row.status}
              title={labels[row.status]}
            >
              {row.locale}
            </span>
          ))}
        </div>
      ))
    ),
    column(
      "indexed",
      "Last indexed",
      pages.map((entry) => (entry.last ? time(entry.last) : "Never"))
    ),
    column(
      "actions",
      "Actions",
      pages.map((entry) => (
        <div className="index-line" key={entry.id}>
          <Button
            margin={false}
            buttonStyle="ghost"
            onClick={() => {
              onOpen(entry);
            }}
          >
            {entry.href ? "Preview" : "Details"}
          </Button>
          <Button
            margin={false}
            disabled={busy}
            buttonStyle="secondary"
            onClick={() => {
              onReindex(entry.id);
            }}
          >
            Reindex
          </Button>
        </div>
      ))
    ),
  ];
  return <Table ariaLabel="Indexed pages" columns={columns} data={pages} />;
}

export function IndexManager() {
  const {
    config: {
      routes: { admin, api },
    },
  } = useConfig();
  const locale = useLocale()?.code ?? defaultLocale;
  const endpoint = `${api}/search-index`;
  const drawer = useDrawerSlug("index-details");
  const confirm = useDrawerSlug("reindex-all");
  const { openModal } = useModal();
  const [result, { setParams }] = usePayloadAPI(endpoint);
  const status = statusSchema.safeParse(result.data).data;
  const [running, setRunning] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [active, setActive] = useState<Entry>();
  const [query, setQuery] = useState("");
  const [state, setState] = useState<Filter>("all");
  const busy = running || result.isLoading;
  const pages = groupPages(status?.items ?? [], locale, admin);
  function reload(page: number, q = query, filter = state) {
    setSelected([]);
    setParams({ page, q, state: filter, refresh: Date.now() });
  }
  function search(value: string) {
    setQuery(value);
    reload(1, value);
  }
  async function run(action: "index" | "retry" | "reindex", ids?: number[]) {
    setRunning(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ids }),
      });
      if (!response.ok) {
        throw new Error("Maintenance failed");
      }
      const { drained, remaining } = z
        .object({ drained: z.number(), remaining: z.boolean() })
        .parse(await response.json());
      toast.success(
        `Processed ${drained} language ${drained === 1 ? "version" : "versions"}.${remaining ? " More work remains." : ""}`
      );
    } catch {
      toast.error("Indexing failed. Review the affected pages and retry.");
    } finally {
      setRunning(false);
      reload(1);
    }
  }
  const lastPage = status ? Math.ceil(status.total / status.limit) : 0;
  return (
    <section className="index-manager">
      <header className="index-line">
        <h1>{heading}</h1>
        <Button
          icon={<RefreshIcon size={16} />}
          aria-label="Refresh status"
          loading={busy}
          buttonStyle="ghost"
          margin={false}
          onClick={() => {
            reload(status?.page ?? 1);
          }}
        />
        {Boolean(status?.failed) && (
          <Button
            margin={false}
            disabled={busy}
            onClick={() => {
              void run("retry");
            }}
          >
            Retry failed
          </Button>
        )}
        {Boolean(status?.pending) && (
          <Button
            margin={false}
            disabled={busy}
            onClick={() => {
              void run("index");
            }}
          >
            Index pending
          </Button>
        )}
        <Button
          margin={false}
          buttonStyle={
            (status?.failed ?? 0) + (status?.pending ?? 0) > 0
              ? "secondary"
              : "primary"
          }
          disabled={busy || !status}
          onClick={() => {
            openModal(confirm);
          }}
        >
          Reindex all
        </Button>
      </header>
      {result.isError && status && <div role="alert">{unavailable}</div>}
      {status ? (
        <>
          <div className="index-line index-stats">
            <Health status={status} />
            <span>
              {status.pages} pages · {status.indexed} versions indexed
            </span>
            {status.last_indexed && (
              <span>Last indexed {time(status.last_indexed)}</span>
            )}
            <span>{status.index}</span>
          </div>
          <div className="index-line index-tools">
            <SearchInput
              aria-label="Search by page title"
              placeholder="Search by page title"
              value={query}
              onChange={search}
              onClear={() => {
                search("");
              }}
            />
            {selected.length > 0 && (
              <Button
                margin={false}
                disabled={busy}
                onClick={() => {
                  void run("reindex", selected);
                }}
              >
                Reindex selected ({selected.length})
              </Button>
            )}
          </div>
          <Tabs<Filter>
            value={state}
            tabs={[
              { label: "All pages", value: "all" },
              { label: "Failed", value: "failed" },
              { label: "Pending", value: "pending" },
              { label: "Indexed", value: "indexed" },
            ]}
            onChange={(filter) => {
              setState(filter);
              reload(1, query, filter);
            }}
          />
          {pages.length > 0 ? (
            <EntryTable
              pages={pages}
              selected={selected}
              onSelect={setSelected}
              onOpen={(entry) => {
                setActive(entry);
                openModal(drawer);
              }}
              onReindex={(id) => {
                void run("reindex", [id]);
              }}
              busy={busy}
            />
          ) : (
            <div className="index-empty">
              {status.pages === 0
                ? "No pages tracked. Reindex all to include published pages."
                : "No pages match this filter."}
            </div>
          )}
          <footer className="index-line">
            <span>
              {status.total} {status.total === 1 ? "page" : "pages"}
            </span>
            {lastPage > 1 && (
              <Pagination
                page={status.page}
                totalPages={lastPage}
                hasPrevPage={status.page > 1}
                hasNextPage={status.page < lastPage}
                onChange={(page) => {
                  reload(page);
                }}
              />
            )}
          </footer>
        </>
      ) : (
        <output>
          {result.isLoading ? "Loading search index…" : unavailable}
        </output>
      )}
      <Drawer slug={drawer} title="Index details" className="index-drawer">
        {active && (
          <Details key={active.id} entry={active} admin={admin} api={api} />
        )}
      </Drawer>
      <ConfirmationModal
        modalSlug={confirm}
        heading="Reindex all pages?"
        body="This rebuilds every published language version and removes outdated entries from search. Your pages will stay published."
        confirmLabel="Reindex all pages"
        confirmingLabel="Reindexing…"
        onConfirm={async () => {
          await run("reindex");
        }}
      />
    </section>
  );
}
