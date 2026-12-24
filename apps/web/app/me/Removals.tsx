"use client";
import { useEffect, useState, type FormEvent } from "react";
import { api, message, when } from "../../lib/api";

type Removal = {
  id: string; kind: string; state: "upheld" | "appealed" | "final" | "overturned"; resolution: string; appeal: string;
  answer: string; created: string; excerpt: string;
};
const outcome = { upheld: "Taken down", appealed: "Appeal waiting", final: "Appeal turned down", overturned: "Put back" };

/** Work of mine that a report took down, why, and one chance to ask again. Nothing shows when there is none. */
export default function Removals() {
  const [items, setItems] = useState<Removal[]>([]);
  const [error, setError] = useState("");
  const load = () => api<Removal[]>("/me/removals").then(setItems).catch((e) => setError(message(e)));
  useEffect(() => { load(); }, []);

  function send(id: string, e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    api(`/me/removals/${id}/appeal`, "POST", Object.fromEntries(new FormData(e.currentTarget)))
      .then(load).catch((x) => setError(message(x)));
  }
  if (!items.length) return <p role="alert">{error}</p>;
  return (
    <section id="removals" style={{ marginTop: 28 }}>
      <h3>Taken down</h3>
      <p role="alert">{error}</p>
      {items.map((r) => (
        <div key={r.id} className="post">
          <small>Your {r.kind} · {when(r.created)}</small> <span className="tag">{outcome[r.state]}</span>
          <p>“{r.excerpt}”</p>
          <p><b>Reason:</b> {r.resolution}</p>
          {r.appeal && <p><b>Your appeal:</b> {r.appeal}</p>}
          {r.answer && <p><b>Answer:</b> {r.answer}</p>}
          {r.state === "upheld" && (
            <form onSubmit={(e) => send(r.id, e)}>
              <label>Think this is wrong? Tell an admin why
                <textarea name="reason" required minLength={10} maxLength={600} />
              </label>
              <button>Send appeal</button> <small>You can appeal each decision once.</small>
            </form>
          )}
        </div>
      ))}
    </section>
  );
}
