import { useState, useEffect, type FormEvent } from "react";
import { request, type Challenge, type Entry } from "../lib/api";

const stations = ["Brief", "Test", "Results", "Discuss"];
export default function Workbench({ item }: { item: Challenge }) {
  const [tab, select] = useState(0);
  const [rows, setRows] = useState<Entry[]>([]),
    [error, fail] = useState(""),
    [busy, lock] = useState(false);
  const url = "/" + item.id;
  useEffect(() => {
    let current = true;
    request<Entry[]>(url + "/entries")
      .then((data) => {
        if (current) setRows(data);
      })
      .catch((e) => fail(e.message));
    return () => {
      current = false;
    };
  }, [url, tab]);
  async function post(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    lock(true);
    fail("");
    try {
      await request(
        url + (tab === 1 ? "/runs" : "/comments"),
        "POST",
        Object.fromEntries(new FormData(form)),
      );
      form.reset();
      if (tab === 1) select(2);
      else setRows(await request<Entry[]>(url + "/entries"));
    } catch (e) {
      fail(String(e));
    } finally {
      lock(false);
    }
  }
  const entries = rows.filter(
    (r) => r.kind === (tab === 2 ? "run" : "comment"),
  );
  return (
    <section>
      <small>{item.category} / Workbench</small>
      <h2>{item.title}</h2>
      <div className="split">
        <div className="desk">
          {stations.map((s, i) => (
            <button key={s} aria-pressed={tab === i} onClick={() => select(i)}>
              {s}
            </button>
          ))}
        </div>
        <div>
          <h3>{stations[tab]}</h3>
          {tab === 0 && (
            <>
              <p>{item.brief}</p>
              <b>Minimise · {item.metric}</b>
              <p>
                <button onClick={() => select(1)}>Start test →</button>
              </p>
            </>
          )}
          {tab === 1 && (
            <p>
              {item.method || item.brief} Record the mean of three trials per
              setup. Measure {item.metric}.
            </p>
          )}
          {(tab === 1 || tab === 3) && (
            <form key={tab} onSubmit={post}>
              {tab === 1 &&
                ["baseline", "variant"].map((k) => (
                  <label key={k}>
                    {k}
                    <input required name={k} type="number" min="0" step="any" />
                  </label>
                ))}
              <textarea
                required
                maxLength={1200}
                name="body"
                aria-label="Notes"
                placeholder={tab === 1 ? "What changed?" : "Share your idea…"}
              />
              <button disabled={busy}>
                {tab === 1 ? "Post result" : "Post comment"}
              </button>
            </form>
          )}
          {tab >= 2 &&
            (!entries.length ? (
              <p>No entries yet.</p>
            ) : (
              entries.map((r) => (
                <article key={r.id}>
                  {r.kind === "run" && (
                    <b>
                      {item.metric} · {r.baseline} → {r.variant}
                    </b>
                  )}
                  <p>{r.body}</p>
                </article>
              ))
            ))}
          <span role="alert">{error}</span>
        </div>
      </div>
    </section>
  );
}
