"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import { statusLabel } from "../../components/Board";
import { api, ApiError, message, num, type ChallengeDetail } from "../../lib/api";
import { useAuth, useRefresh } from "../../lib/auth";
import Brief from "./Brief";
import Desk from "./Desk";
import Discuss from "./Discuss";
import Results from "./Results";
import { label, stations, type Station } from "./stations";
import Test from "./Test";

// The route remounts this component when the station changes, so the loaded challenge and the pending
// keyboard focus are kept here to avoid a loading flash and a lost focus ring.
const loaded = new Map<string, ChallengeDetail>();
let focusAfterMove: Station | null = null;

export default function Workbench({ id, station }: { id: string; station: Station }) {
  const router = useRouter();
  const query = useSearchParams();
  const { user, ready } = useAuth();
  const [item, setItem] = useState<ChallengeDetail | null>(loaded.get(id) ?? null);
  const [error, setError] = useState<{ text: string; missing: boolean } | null>(null);

  const load = useCallback(() => {
    api<ChallengeDetail>(`/challenges/${id}`)
      .then((data) => { loaded.set(id, data); setItem(data); setError(null); })
      .catch((e) => setError({ text: message(e), missing: e instanceof ApiError && e.status === 404 }));
  }, [id]);
  useEffect(() => {
    if (ready) load();
  }, [ready, user?.id, load]);
  useRefresh(load);

  // One source of truth: the URL. Tiles, tabs and links all navigate, so Back restores the last station.
  const go = useCallback((next: Station, params = "") => {
    router.push(`/c/${id}/${next}${params}`, { scroll: false });
  }, [router, id]);

  function keys(e: KeyboardEvent<HTMLDivElement>) {
    const at = stations.indexOf(station);
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: 3 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = stations[(to + 4) % 4];
    focusAfterMove = next;
    go(next);
  }
  useEffect(() => {
    if (focusAfterMove !== station || !item) return;
    focusAfterMove = null;
    document.getElementById(`tab-${station}`)?.focus();
  }, [station, item]);

  if (error && (!item || error.missing)) {
    return (
      <div className="page">
        <div className="panel narrow">
          <h2>{error.missing ? "This challenge is not available" : "We could not load this challenge"}</h2>
          <p role="alert">{error.missing ? "It may be private, still in review, or the link may be wrong." : error.text}</p>
          <div className="row">
            {!error.missing && <button type="button" onClick={load}>Retry</button>}
            <Link href="/#board" className="btn">Back to the board</Link>
          </div>
        </div>
      </div>
    );
  }
  if (!item) return <p className="page muted">Loading workbench…</p>;

  const counts: Partial<Record<Station, number>> = { results: item.runs, discuss: item.comments };
  const wide = station === "test" && (Boolean(item.model) || item.playable);   // the 3D view needs the room, and the tabs already say where you are
  const Panel = { brief: Brief, test: Test, results: Results, discuss: Discuss }[station];
  return (
    <div className="page">
      <div className="panel">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <small>
            <Link href="/#board">← Board</Link> &nbsp;/&nbsp; {item.category} / {num(item)}
          </small>
          <span className={`tag ${item.status}`}>{statusLabel[item.status]}</span>
        </div>
        <h2 style={{ margin: "12px 0 18px" }}>{item.title}</h2>
        {error && <p role="alert">Could not refresh: {error.text} <button type="button" className="mini" onClick={load}>Retry</button></p>}
        <div className="row tabs" role="tablist" aria-label="Workbench stations" onKeyDown={keys}>
          {stations.map((s) => (
            <button key={s} type="button" role="tab" id={`tab-${s}`} aria-selected={s === station}
              aria-controls="station-panel" tabIndex={s === station ? 0 : -1} onClick={() => go(s)}>
              {label[s]} {counts[s] ?? ""}
            </button>
          ))}
        </div>
        <div className={wide ? "work wide" : "work"}>
          {!wide && <Desk active={station} code={num(item)} onSelect={go} />}
          <div role="tabpanel" id="station-panel" aria-labelledby={`tab-${station}`} key={station}>
            <Panel item={item} go={go} reload={load} focus={query.get(station === "discuss" ? "comment" : "run")} />
          </div>
        </div>
      </div>
    </div>
  );
}

export interface PanelProps {
  item: ChallengeDetail;
  go: (station: Station, params?: string) => void;
  reload: () => void;
  focus: string | null;
}
