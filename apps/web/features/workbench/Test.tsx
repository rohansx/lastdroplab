"use client";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import TapFigure, { ANGLES } from "../../components/TapFigure";
import { api, gain, message, type Design, type Run } from "../../lib/api";
import { useAuth, useGate } from "../../lib/auth";
import { track } from "../../lib/track";
import DesignPicker from "./DesignPicker";
import Model from "./Model";
import { MethodEditor } from "./ReviewerTools";
import Trials, { readings, type Pair } from "./Trials";
import type { PanelProps } from "./Workbench";

// The 3D viewer is heavy, so it is only fetched when someone asks to inspect the model.
const Viewer = dynamic(() => import("./Viewer"), { ssr: false, loading: () => <p className="muted">Loading 3D model…</p> });
const HAS_MODEL = new Set(["1"]);   // ponytail: one hand-built scene; make this a challenge field with the second model.

type Draft = { pairs: Pair[]; notes: string; failed: string; conditions: string; kind: Run["kind"]; revision: string; angle: number };
const blank: Draft = { pairs: [["", ""], ["", ""], ["", ""]], notes: "", failed: "0", conditions: "", kind: "physical", revision: "", angle: 18 };
const kinds: [Run["kind"], string][] = [
  ["physical", "Physical test · I built and measured it"],
  ["simulation", "Simulation · computed, not measured"],
  ["illustration", "Illustration · a concept, never ranked"],
];

/** This panel only renders in the browser after the challenge has loaded, so reading storage here is safe. */
function restore(key: string): Draft {
  try {
    const saved = localStorage.getItem(key);
    return saved ? { ...blank, ...JSON.parse(saved) } : blank;
  } catch {
    return blank;   // private mode or corrupt data: start from a blank sheet
  }
}

export default function Test({ item, go, reload }: PanelProps) {
  const repeatId = useSearchParams().get("repeat");
  const { user } = useAuth();
  const gate = useGate();
  const storageKey = `ldl.draft.${item.id}`;
  const [draft, setDraft] = useState<Draft>(() => restore(storageKey));
  const [designs, setDesigns] = useState<Design[]>([]);
  const [original, setOriginal] = useState<Run | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [show3d, setShow3d] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const uploaded = useRef(new Map<string, string>());   // file fingerprint -> asset id, so a retry never re-uploads
  const protocol = item.protocol;

  // Unsaved readings survive reloads, sign-in redirects and lost connections.
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(draft));
    } catch {
      // Storage unavailable: the draft lives for this page view only.
    }
  }, [draft, storageKey]);

  useEffect(() => track("test_started", item.id), [item.id]);

  const loadDesigns = useCallback(() => {
    api<Design[]>(`/challenges/${item.id}/designs`).then(setDesigns).catch((e) => setError(message(e)));
  }, [item.id]);
  useEffect(loadDesigns, [loadDesigns, user?.id]);
  useEffect(() => {
    if (!repeatId) return setOriginal(null);
    api<Run>(`/runs/${repeatId}`)
      .then((run) => { setOriginal(run); setDraft((d) => ({ ...d, revision: run.revision ?? "", kind: "physical" })); })
      .catch((e) => setError(message(e)));
  }, [repeatId]);

  if (!protocol || !item.can.participate) {
    return <p>Testing opens once this brief is published with an agreed measurement.</p>;
  }
  const patch = (change: Partial<Draft>) => setDraft((d) => ({ ...d, ...change }));
  const params: Record<string, number> = HAS_MODEL.has(item.id) ? { tilt_deg: draft.angle } : {};

  const needsEvidence = protocol.evidence_required && draft.kind !== "illustration";

  async function submit() {
    const pairs = readings(draft.pairs);
    if (!pairs) return setError("Fill in every baseline and design reading, or remove the empty trial.");
    if (needsEvidence && !files.length) {
      return setError("Add a photo or video of your setup. Without evidence a result cannot be reviewed for ranking.");
    }
    setBusy(true);
    setError("");
    try {
      const evidence_ids: string[] = [];
      for (const file of files) {
        const print = `${file.name}:${file.size}:${file.lastModified}`;
        if (!uploaded.current.has(print)) {
          const body = new FormData();
          body.append("file", file);
          uploaded.current.set(print, (await api<{ id: string }>("/assets", "POST", body)).id);
        }
        evidence_ids.push(uploaded.current.get(print)!);
      }
      const run = await api<Run>("/runs", "POST", {
        challenge_id: item.id, pairs, notes: draft.notes, kind: draft.kind, evidence_ids,
        ...(draft.kind === "physical" && { failed: Number(draft.failed), conditions: draft.conditions }),
        revision_id: draft.revision || null, repeat_of: original?.id ?? null, protocol_id: protocol!.id,
      });
      localStorage.removeItem(storageKey);
      go("results", `?run=${run.id}&posted=1`);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h3>{protocol.metric}</h3>
      {original && (
        <div className="callout warm">
          <b>Independent repeat of @{original.performer}’s run.</b> They measured {gain(original).text}
          {original.design_title && <> with “{original.design_title}” revision {original.revision_number}</>}.
          Rebuild the same design, follow the same method and report what you get, even if it disagrees.
        </div>
      )}
      <dl className="kv">
        <dt>Method v{protocol.version}</dt>
        <dd>{protocol.method}</dd>
        {protocol.constraints && (<><dt>Keep fixed</dt><dd>{protocol.constraints}</dd></>)}
        <dt>Trials</dt>
        <dd>Alternate baseline and your design. {protocol.min_pairs} pairs or more to be ranked.</dd>
      </dl>
      {item.can.review && <MethodEditor item={item} reload={reload} />}
      {item.model && !original && (
        <>
          <p><a href="#real-test">Did it for real? Record your readings ↓</a></p>
          <Model item={item} onSaved={(run) => go("results", `?run=${run}`)} />
          <h4 id="real-test">Or record your own physical test</h4>
        </>
      )}
      {HAS_MODEL.has(item.id) && (
        <>
          {show3d ? (
            <Viewer angle={draft.angle} onAngle={(angle) => patch({ angle })} onClose={() => setShow3d(false)} />
          ) : (
            <TapFigure angle={draft.angle} onAngle={(angle) => patch({ angle })} caption="Illustration only · not a calculation" />
          )}
          <div className="row" style={{ margin: "10px 0 18px" }}>
            <span className="label">Spoon tilt</span>
            {ANGLES.map((a) => (
              <button key={a} type="button" className="pill" aria-pressed={draft.angle === a} onClick={() => patch({ angle: a })}>{a}°</button>
            ))}
            {!show3d && <button type="button" onClick={() => setShow3d(true)}>◈ Inspect in 3D</button>}
          </div>
        </>
      )}
      <DesignPicker challenge={item.id} designs={designs} value={draft.revision} locked={Boolean(original)} params={params}
        onChange={(revision) => patch({ revision })}
        onCreated={(revision) => { patch({ revision }); loadDesigns(); }} />
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); gate(submit); }}>
        <Trials pairs={draft.pairs} onChange={(pairs) => patch({ pairs })} protocol={protocol} />
        <label style={{ marginTop: 16 }}>
          What kind of result is this?
          <select className="wide" value={draft.kind} disabled={Boolean(original)}
            onChange={(e) => patch({ kind: e.target.value as Run["kind"] })}>
            {kinds.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </label>
        <label>
          Evidence {needsEvidence ? "(needed to be ranked)" : "(optional)"}
          <input type="file" multiple accept="image/jpeg,image/png,video/mp4,.glb"
            onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 6))} />
        </label>
        <p className="muted">
          Photos up to 8 MB, MP4 up to 50 MB. Location data is stripped. Files stay private until a reviewer accepts the run.
        </p>
        {draft.kind === "physical" && (
          <>
            <label>
              Failed attempts
              <input type="number" min={0} max={100} step={1} required value={draft.failed}
                onChange={(e) => patch({ failed: e.target.value })} />
            </label>
            <p className="muted">Tries that gave no reading, such as a crash or a spill. They are shown beside your score.</p>
            <label>
              Test conditions (optional)
              <input maxLength={300} value={draft.conditions} placeholder="How it was launched, poured or held, and where"
                onChange={(e) => patch({ conditions: e.target.value })} />
            </label>
          </>
        )}
        <label>
          Notes
          <textarea required maxLength={1200} value={draft.notes} onChange={(e) => patch({ notes: e.target.value })}
            placeholder={draft.kind === "simulation"
              ? "Solver and version, mesh, boundary conditions, convergence."
              : "What changed? Include your setup, instrument and anything that went wrong."} />
        </label>
        <p role="alert">{error}</p>
        <div className="row">
          <button className="orange" disabled={busy}>{busy ? "Posting…" : original ? "Post repeat ↗" : "Post result ↗"}</button>
          {!user && <span className="muted">You will be asked to sign in. Your readings are kept.</span>}
          {error && <span className="muted">Your readings are saved on this device.</span>}
        </div>
      </form>
    </>
  );
}
