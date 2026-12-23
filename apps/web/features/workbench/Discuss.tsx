"use client";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, message, when, type Comment } from "../../lib/api";
import { useAuth, useGate } from "../../lib/auth";
import { ReportButton } from "./Share";
import type { PanelProps } from "./Workbench";

function Composer({ challenge, parent, onDone, onCancel }: {
  challenge: string; parent?: string; onDone: () => void; onCancel?: () => void;
}) {
  const gate = useGate();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    gate(async () => {
      setBusy(true);
      setError("");
      try {
        await api(`/challenges/${challenge}/comments`, "POST", { body: new FormData(form).get("body"), parent_id: parent ?? null });
        form.reset();
        onDone();
      } catch (e) {
        setError(message(e));
      } finally {
        setBusy(false);
      }
    });
  }
  return (
    <form onSubmit={send}>
      <textarea name="body" required maxLength={2000} autoFocus={Boolean(parent)} aria-label={parent ? "Your reply" : "Your comment"}
        placeholder={parent ? "Write a reply…" : "Ask a question, suggest a shape, flag a flaw in the method or volunteer to repeat a test…"} />
      <div className="row">
        <button className={parent ? "mini" : "orange"} disabled={busy}>{parent ? "Reply" : "Post comment"}</button>
        {onCancel && <button type="button" className="mini plain" onClick={onCancel}>Cancel</button>}
        <span role="alert">{error}</span>
      </div>
    </form>
  );
}

export default function Discuss({ item, focus, reload }: PanelProps) {
  const { user } = useAuth();
  const gate = useGate();
  const [thread, setThread] = useState<Comment[] | null>(null);
  const [error, setError] = useState("");
  const [replying, setReplying] = useState("");
  const [editing, setEditing] = useState("");
  const reviewer = user && user.role !== "member";

  const load = useCallback(() => {
    api<Comment[]>(`/challenges/${item.id}/comments`)
      .then((rows) => { setThread(rows); setError(""); })
      .catch((e) => setError(message(e)));
  }, [item.id]);
  useEffect(load, [load, user?.id]);
  useEffect(() => {
    if (thread && focus) document.getElementById(`comment-${focus}`)?.scrollIntoView({ block: "center" });
  }, [thread, focus]);

  const act = (run: () => Promise<unknown>) => () =>
    gate(() => { run().then(() => { load(); reload(); }).catch((e) => setError(message(e))); });
  const changed = () => { setReplying(""); setEditing(""); load(); reload(); };

  function saveEdit(id: string) {
    return (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      api(`/comments/${id}`, "PATCH", { body: new FormData(e.currentTarget).get("body") })
        .then(changed)
        .catch((err) => setError(message(err)));
    };
  }

  function render(c: Comment, reply = false) {
    const gone = c.state !== "visible";
    return (
      <div key={c.id} id={`comment-${c.id}`}
        className={`post ${reply ? "reply" : ""} ${c.pinned ? "pinned" : ""} ${focus === c.id ? "target" : ""}`}>
        {gone ? (
          <p className="muted">{c.state === "deleted" ? "This comment was deleted by its author." : "This comment was hidden by a reviewer."}</p>
        ) : (
          <>
            <small>
              {c.pinned && "📌 Method note · "}
              <Link href={`/u/${c.author}`}>@{c.author}</Link>
              {c.author_role !== "member" && " · reviewer"} · {when(c.created)}{c.edited && " · edited"}
            </small>
            {editing === c.id ? (
              <form onSubmit={saveEdit(c.id)}>
                <textarea name="body" required maxLength={2000} defaultValue={c.body} aria-label="Edit comment" autoFocus />
                <div className="row">
                  <button className="mini">Save</button>
                  <button type="button" className="mini plain" onClick={() => setEditing("")}>Cancel</button>
                </div>
              </form>
            ) : (
              <p>{c.body}</p>
            )}
            <div className="row">
              {!c.mine && (
                <button type="button" className="mini" aria-pressed={c.reacted} title="Helpful: this explanation moved things forward"
                  onClick={act(() => api(`/comments/${c.id}/helpful`, c.reacted ? "DELETE" : "PUT"))}>
                  Helpful {c.helpful || ""}
                </button>
              )}
              {c.mine && c.helpful > 0 && <span className="muted">{c.helpful} found this helpful</span>}
              {!reply && item.can.participate && (
                <button type="button" className="mini plain" onClick={() => gate(() => setReplying(c.id))}>Reply</button>
              )}
              {c.mine && <button type="button" className="mini plain" onClick={() => setEditing(c.id)}>Edit</button>}
              {c.mine && (
                <button type="button" className="mini plain" onClick={act(() => api(`/comments/${c.id}`, "DELETE"))}>Delete</button>
              )}
              {reviewer && !reply && (
                <button type="button" className="mini plain" onClick={act(() => api(`/comments/${c.id}/pin`, c.pinned ? "DELETE" : "PUT"))}>
                  {c.pinned ? "Unpin" : "Pin as method note"}
                </button>
              )}
              {!c.mine && <ReportButton kind="comment" target={c.id} />}
            </div>
          </>
        )}
        {replying === c.id && <Composer challenge={item.id} parent={c.id} onDone={changed} onCancel={() => setReplying("")} />}
        {thread!.filter((r) => r.parent === c.id).reverse().map((r) => render(r, true))}
      </div>
    );
  }

  return (
    <>
      <h3>Discussion</h3>
      {item.can.participate
        ? <Composer challenge={item.id} onDone={changed} />
        : <p>Discussion opens when this brief is published.</p>}
      <p role="alert">{error}</p>
      {!thread && !error && <p className="muted">Loading discussion…</p>}
      {thread && !thread.length && <p>No comments yet. Start the conversation.</p>}
      {thread?.filter((c) => !c.parent).map((c) => render(c))}
    </>
  );
}
