"use client";
import { useEffect, useState, type FormEvent } from "react";
import { api, message } from "../../lib/api";
import { useGate } from "../../lib/auth";
import { PLAIN } from "./plain";

type Inputs = Record<string, number>;

/** Say what you want and Claude sets the values, or tap an idea. Nobody has to know what a corner radius is. */
export default function Wish({ challenge, template, onPick }: { challenge: string; template: string; onPick: (p: Inputs) => void }) {
  const plain = PLAIN[template];
  const gate = useGate();
  const [ai, setAi] = useState(true);      // assumed until the server says otherwise, so the buttons below do not jump as someone goes to tap one
  const [wish, setWish] = useState("");
  const [why, setWhy] = useState("");
  const [state, setState] = useState({ busy: false, error: "" });
  useEffect(() => { api<{ ai: boolean }>("/starters").then((s) => setAi(s.ai)).catch(() => {}); }, []);

  async function ask() {
    setState({ busy: true, error: "" });
    setWhy("");
    try {
      const got = await api<{ params: Inputs; why: string }>(`/challenges/${challenge}/tune`, "POST", { wish: wish.trim() || plain.hint });
      onPick(got.params);
      setWhy(got.why);
      setState({ busy: false, error: "" });
    } catch (e) {
      setState({ busy: false, error: message(e) });
    }
  }
  return (
    <div className="wish">
      {ai && (
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); gate(ask); }}>
          <label htmlFor="wish">Tell Claude what you want</label>
          <div className="row">
            <input id="wish" value={wish} maxLength={200} placeholder={plain.hint} onChange={(e) => setWish(e.target.value)} />
            <button className="orange" disabled={state.busy}>{state.busy ? "Thinking…" : "Try it →"}</button>
          </div>
        </form>
      )}
      <div className="row">
        <span className="label">{ai ? "Or tap" : "Try"}</span>
        {plain.ideas.map((i) => (
          <button key={i.label} type="button" className="pill" onClick={() => { setWhy(""); onPick(i.params); }}>{i.label}</button>
        ))}
      </div>
      {why && <p role="status"><b>Claude:</b> {why}</p>}
      <p role="alert">{state.error}</p>
    </div>
  );
}
