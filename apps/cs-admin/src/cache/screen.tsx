import { useEffect, useState } from "react";

import type { Gateway, Stack, stackClient } from "./gateways";
import { plan } from "./gateways";

function message(error: unknown) {
  return error instanceof Error && error.name === "Error"
    ? error.message
    : "Unable to read stack data. Check App Permissions and reload.";
}

function review(stack: Stack, rows: Gateway[]) {
  try {
    return { changes: plan(stack, rows) };
  } catch (error) {
    return { changes: [], error: message(error) };
  }
}

export function Destinations({
  client,
}: {
  client: ReturnType<typeof stackClient>;
}) {
  const [stack, setStack] = useState<Stack>();
  const [rows, setRows] = useState<Gateway[]>([]);
  const [busy, setBusy] = useState(true);
  const [alert, setAlert] = useState("");
  const [notice, setNotice] = useState("");
  const [stale, setStale] = useState(false);

  async function refresh(save: boolean) {
    setBusy(true);
    setAlert("");
    setNotice("");
    try {
      const current =
        save && stack ? await client.apply(stack, rows) : await client.load();
      setStack(current);
      setRows(current.saved);
      setStale(false);
      if (save) {
        setNotice("Webhook settings saved.");
      }
    } catch (error) {
      setStale(true);
      setAlert(
        message(error) +
          (save
            ? " Some changes may have been saved. Reload before editing."
            : "")
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    async function load() {
      try {
        const current = await client.load();
        setStack(current);
        setRows(current.saved);
      } catch (error) {
        setStale(true);
        setAlert(message(error));
      } finally {
        setBusy(false);
      }
    }
    void load();
  }, [client]);

  const { changes, error: validation } = stack
    ? review(stack, rows)
    : { changes: [], error: "" };
  function edit(next: Gateway[]) {
    setNotice("");
    setRows(next);
  }
  function update(key: string, patch: Partial<Gateway>) {
    edit(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }
  const removed =
    stack?.saved.filter((s) => !rows.some((row) => row.key === s.key)) ?? [];
  const ready =
    stack && stack.branches.length > 0 && stack.environments.length > 0;
  const resetLabel =
    changes.length || validation ? "Discard changes" : "Refresh";
  return (
    <>
      <header>
        <div>
          <h1>Frontend destinations</h1>
          <p>
            Notify each frontend when Contentstack publishes or unpublishes an
            entry or asset.
          </p>
        </div>
        <button
          type="button"
          disabled={!ready || busy || stale}
          onClick={() => {
            edit([
              ...rows,
              {
                branch: stack?.branches[0] ?? "",
                enabled: false,
                environment: stack?.environments[0]?.uid ?? "",
                key: crypto.randomUUID().slice(0, 12),
                origin: "",
              },
            ]);
          }}
        >
          + Add destination
        </button>
      </header>
      {alert && <p role="alert">{alert}</p>}
      {stack && (
        <fieldset disabled={busy || stale}>
          {!ready && (
            <p role="alert">
              No available branches or publishing environments. Check stack
              permissions.
            </p>
          )}
          {stack.skipped > 0 && (
            <p role="alert">
              {stack.skipped} unexpected or duplicate webhook definitions left
              untouched. Check Stack Settings.
            </p>
          )}
          {!rows.length && !removed.length && (
            <section className="empty">
              <strong>No destinations configured</strong>
              <p>
                Add a frontend for a branch and publishing environment. New
                destinations start disabled.
              </p>
            </section>
          )}
          {rows.map((row, index) => {
            const action = changes.find(
              (change) => change.row.key === row.key
            )?.method;
            const saved = stack.saved.find((s) => s.key === row.key);
            return (
              <section key={row.key} aria-label={`Destination ${index + 1}`}>
                <div className="bar">
                  <strong>Destination {index + 1}</strong>
                  {saved && <small title={saved.uid}>ID · {saved.uid}</small>}
                  {(!saved || action) && (
                    <span className="badge">{saved ? "Edited" : "New"}</span>
                  )}
                  <button
                    className="remove"
                    type="button"
                    onClick={() => {
                      edit(rows.filter((r) => r.key !== row.key));
                    }}
                  >
                    Remove
                  </button>
                </div>
                <div className="fields">
                  <label>
                    Branch
                    <select
                      value={row.branch}
                      onChange={(e) => {
                        update(row.key, { branch: e.target.value });
                      }}
                    >
                      {!stack.branches.includes(row.branch) && (
                        <option value={row.branch}>
                          {row.branch} (unavailable)
                        </option>
                      )}
                      {stack.branches.map((uid) => (
                        <option key={uid}>{uid}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Publishing environment
                    <select
                      value={row.environment}
                      onChange={(e) => {
                        update(row.key, { environment: e.target.value });
                      }}
                    >
                      {!stack.environments.some(
                        (e) => e.uid === row.environment
                      ) && (
                        <option value={row.environment}>
                          {row.environment} (unavailable)
                        </option>
                      )}
                      {stack.environments.map((env) => (
                        <option key={env.uid} value={env.uid}>
                          {env.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Frontend origin
                    <input
                      type="url"
                      placeholder="https://www.example.com"
                      value={row.origin}
                      onChange={(e) => {
                        update(row.key, { origin: e.target.value });
                      }}
                    />
                  </label>
                </div>
                <div className="bar bottom">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={row.enabled}
                      onChange={(e) => {
                        update(row.key, { enabled: e.target.checked });
                      }}
                    />
                    Enabled
                  </label>
                  <small>
                    POST {row.origin.replace(/\/$/u, "")}/api/cms/invalidate
                  </small>
                </div>
              </section>
            );
          })}
          {removed.map((row) => (
            <section className="bar" key={row.key}>
              <span>
                Remove {row.origin} · {row.branch} /{" "}
                {stack.environments.find((e) => e.uid === row.environment)
                  ?.name ?? row.environment}
              </span>
              <button
                type="button"
                onClick={() => {
                  edit([...rows, row]);
                }}
              >
                Undo
              </button>
            </section>
          ))}
        </fieldset>
      )}
      <footer>
        <div aria-live="polite">
          {busy
            ? "Reading stack…"
            : notice ||
              validation ||
              (changes.length
                ? `${changes.length} pending · ${removed.length} to remove`
                : "No pending changes")}
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            void refresh(false);
          }}
        >
          {stale ? "Reload" : resetLabel}
        </button>
        <button
          type="button"
          className="primary"
          disabled={busy || stale || !changes.length || !!validation}
          onClick={() => {
            void refresh(true);
          }}
        >
          Apply changes
        </button>
      </footer>
      <p>
        Applying changes updates the stack immediately. Closing App Config won’t
        undo changes.
      </p>
      <aside className="cache-setup">
        {stack?.saved.some((row) => row.enabled) ? (
          <>
            <strong>Verify each enabled frontend</strong>
            <ol>
              <li>
                Publish a change. In <strong>Stack Settings → Webhooks</strong>,
                check for HTTP 200 and <code>invalidated</code> above zero.
                Confirm the change on the site. HTTP 204 means the branch or
                environment did not match.
              </li>
              <li>
                Webhooks invalidate immediately in both modes. To reduce
                background reads, set <code>CMS_CACHE_MODE=webhook</code> on the
                verified frontend and redeploy. This extends the fallback from
                15 minutes to 24 hours.
              </li>
              <li>
                Publish again and check the response for{" "}
                <code>&quot;cacheMode&quot;: &quot;webhook&quot;</code>.
              </li>
            </ol>
          </>
        ) : (
          <p>
            Keep <code>CMS_CACHE_MODE=timed</code> for a 15-minute fallback. To
            use a longer fallback, enable a destination and apply changes first.
          </p>
        )}
      </aside>
    </>
  );
}
