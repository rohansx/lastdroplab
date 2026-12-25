"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, useRef, type ReactNode } from "react";
import { api, groups, message, num, pct, type Challenge, type Page } from "../lib/api";
import { useAuth, useRefresh } from "../lib/auth";
import { kitFor } from "../lib/kit";
import SketchFigure from "../features/sketch/SketchFigure";
import { validate } from "../features/sketch/scene";
import { VoteButton } from "./Signals";

const sorts = [
  ["featured", "Featured"], ["votes", "Most voted"], ["newest", "Newest"],
  ["discussed", "Most discussed"], ["replication", "Needs replication"],
];
export const statusLabel: Record<string, string> = {
  open: "Open", testing: "Needs a repeat", replicated: "Replicated", draft: "Draft", submitted: "In review",
  archived: "Archived",
};
// Pages already loaded, per query, so Back returns to the same cards and scroll position.
const cache = new Map<string, Page>();

export function Card({ item, note }: { item: Challenge; note?: ReactNode }) {
  return (
    <article className="card">
      <small>{item.category} · {statusLabel[item.status]}{item.sponsor && ` · Sponsored by ${item.sponsor}`}</small>
      {validate(item.scene) ? (
        <div className="art"><SketchFigure scene={item.scene} caption={`fig. ${num(item).toLowerCase()}`} /></div>
      ) : (
        <div className="pen numeral" aria-hidden="true">№ {num(item).toLowerCase()}</div>
      )}
      <section>
        <h3><Link href={`/c/${item.id}`}>{item.title}</Link></h3>
        <span className="muted">{item.metric || "Measurement to be defined"}</span>
        <span className="muted">{item.playable ? <><b>▶ Play it here</b> or try at home</> : "Try at home"}{item.min_pairs && ` · ${2 * item.min_pairs} tries`}</span>
        {kitFor(item.id) && <span className="muted">You need: {kitFor(item.id)}</span>}
        {note && <p className="dare">{note}</p>}
        <div className="row">
          <VoteButton id={item.id} voted={item.voted} votes={item.votes} />
          <Link href={`/c/${item.id}/discuss`} className="btn plain">{item.comments} comments</Link>
          {item.best_percent !== null && item.best_percent > 0 ? (
            <span className="win" title="Best accepted physical result against baseline">{pct(item.best_percent)} better</span>
          ) : (
            <span aria-hidden="true">↗</span>
          )}
        </div>
      </section>
    </article>
  );
}

export function Line({ item }: { item: Challenge }) {
  return (
    <div className="line">
      <Link href={`/c/${item.id}`}>#{num(item)} · {item.title}</Link>
      <small>{item.category}</small>
      <span className="muted">{statusLabel[item.status]}</span>
      <span className="muted">{item.comments} replies</span>
      <VoteButton id={item.id} voted={item.voted} votes={item.votes} />
    </div>
  );
}

export default function Board() {
  const router = useRouter();
  const path = usePathname();
  const query = useSearchParams();
  const { user } = useAuth();
  const get = (key: string, fallback = "") => query.get(key) ?? fallback;
  const [q, category, sort, view] = [get("q"), get("category"), get("sort", "featured"), get("view", "cards")];
  const playable = get("playable") === "true";
  const key = new URLSearchParams({ q, category, sort, ...(playable && { playable: "true" }) }).toString();
  const [page, setPage] = useState<Page | null>(cache.get(key) ?? null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState(q);
  // When the URL changes from outside (a nav link, Back), the box follows it.
  const [seenQ, setSeenQ] = useState(q);
  if (seenQ !== q) {
    setSeenQ(q);
    if (typed.trim() !== q) setTyped(q);
  }
  const latest = useRef(key);
  latest.current = key;

  // Filters live in the URL so a view can be shared; changing one starts again from the first page.
  const set = useCallback((name: string, value: string) => {
    const next = new URLSearchParams(query.toString());
    if (value) next.set(name, value);
    else next.delete(name);
    router.replace(path + (next.size ? "?" + next : ""), { scroll: false });
  }, [query, router, path]);

  const load = useCallback(async (cursor: number) => {
    setBusy(true);
    setError("");
    try {
      const size = cursor ? 21 : Math.max(21, cache.get(key)?.items.length ?? 0);
      const next = await api<Page>(`/challenges?${key}&cursor=${cursor}&size=${Math.min(size, 50)}`);
      if (!cursor && (cache.get(key)?.items.length ?? 0) > size) return;   // "Show more" finished first: keep the longer list
      const merged = cursor ? { ...next, items: [...(cache.get(key)?.items ?? []), ...next.items] } : next;
      cache.set(key, merged);
      if (latest.current === key) setPage(merged);   // a slow answer to an older filter must not replace a newer one
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }, [key]);
  const reload = useCallback(() => void load(0), [load]);

  useEffect(() => {
    setPage(cache.get(key) ?? null);
    reload();
  }, [key, user?.id, reload]);
  useRefresh(reload);
  useEffect(() => {
    if (typed.trim() === q) return;
    const timer = setTimeout(() => set("q", typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed, q, set]);

  const items = page?.items ?? [];
  return (
    <section id="board" aria-label="Challenge board">
      <div className="bar row">
        <h2>Challenge board <sup style={{ font: "15px monospace" }}>{page?.total ?? ""}</sup></h2>
        <div className="row">
          <input type="search" aria-label="Search challenges" placeholder="Search challenges" value={typed}
            onChange={(e) => setTyped(e.target.value)} />
          <select aria-label="Sort" value={sort} onChange={(e) => set("sort", e.target.value === "featured" ? "" : e.target.value)}>
            {sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <button type="button" onClick={() => set("view", view === "list" ? "" : "list")}>
            {view === "list" ? "▦ Cards" : "☰ List"}
          </button>
        </div>
      </div>
      <div className="row filter" role="group" aria-label="Category">
        <button type="button" className="pill" aria-pressed={playable} onClick={() => set("playable", playable ? "" : "true")}>▶ Playable now</button>
        {["All", ...groups].map((c) => {
          const active = (c === "All" && !category) || c === category;
          return (
            <button key={c} type="button" className="pill" aria-pressed={active}
              onClick={() => set("category", c === "All" ? "" : c)}>{c}</button>
          );
        })}
      </div>
      <p role="alert">{error}</p>
      {error && <button type="button" onClick={reload}>Retry</button>}
      {view === "list" ? (
        <div>{items.map((c) => <Line key={c.id} item={c} />)}</div>
      ) : (
        <div className="grid">{items.map((c) => <Card key={c.id} item={c} />)}</div>
      )}
      {page && !items.length && !error && (
        <p>{sort === "replication"
          ? "Nothing is waiting for a repeat right now. Post the first result on any open challenge."
          : "No matches. Try another keyword or category."}</p>
      )}
      {!page && !error && <p className="muted">Loading challenges…</p>}
      {page?.next_cursor != null && (
        <p style={{ textAlign: "center", marginTop: 26 }}>
          <button type="button" disabled={busy} onClick={() => load(page.next_cursor!)}>
            {busy ? "Loading…" : `Show more · ${page.total - items.length} left`}
          </button>
        </p>
      )}
    </section>
  );
}
