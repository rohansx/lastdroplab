"use client";
import { useState, useEffect, type FormEvent } from "react";
import Workbench from "../features/Workbench";
import { request, type Challenge } from "../lib/api";

export default function Page() {
  const [items, setItems] = useState<Challenge[]>([]),
    [search, filter] = useState(""),
    [selected, open] = useState("1");
  const [error, fail] = useState(""),
    [busy, lock] = useState(false),
    [adding, add] = useState(false);
  async function load() {
    setItems(
      (await request<Challenge[]>()).sort(
        (a, b) => b.votes - a.votes || Number(a.id) - Number(b.id),
      ),
    );
  }
  useEffect(() => {
    load().catch((e) => fail(e.message));
  }, []);
  async function vote(c: Challenge) {
    lock(true);
    fail("");
    try {
      await request("/" + c.id + "/vote", c.voted ? "DELETE" : "PUT");
      await load();
    } catch (e) {
      fail(String(e));
    } finally {
      lock(false);
    }
  }
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    lock(true);
    fail("");
    try {
      const data = Object.fromEntries(new FormData(e.currentTarget));
      const { id } = await request<{ id: string }>("", "POST", data);
      await load();
      open(id);
      add(false);
      filter("");
    } catch (e) {
      fail(String(e));
    } finally {
      lock(false);
    }
  }
  const active = items.find((c) => c.id === selected);
  return (
    <main>
      <header>
        <b>✳ Last Drop Lab</b>
        <button onClick={() => add(!adding)}>
          {adding ? "Cancel" : "+ Submit challenge"}
        </button>
      </header>
      <h1>
        Small problems.
        <br />
        <em>Big experiments.</em>
      </h1>
      {adding && (
        <form onSubmit={create}>
          <select aria-label="Category" name="category">
            {["Kitchen", "Bathroom", "Home", "Outdoors", "Other"].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          {["title", "metric", "brief", "method"].map((k) => (
            <label key={k}>
              {k}
              <input
                name={k}
                required
                maxLength={["title", "metric"].includes(k) ? 100 : 1200}
              />
            </label>
          ))}
          <button disabled={busy}>Publish challenge</button>
        </form>
      )}
      <span role="alert">{error}</span>
      {active && <Workbench key={active.id} item={active} />}
      <h2>Challenge board · {items.length}</h2>
      <input
        type="search"
        aria-label="Search"
        placeholder="Search by title or category"
        value={search}
        onChange={(e) => filter(e.target.value)}
      />
      <div className="cards">
        {items
          .filter((c) =>
            (c.title + " " + c.category)
              .toLowerCase()
              .includes(search.toLowerCase()),
          )
          .map((c) => (
            <article key={c.id}>
              <small>{c.category}</small>
              <h3>{c.title}</h3>
              <p>{c.metric}</p>
              <button
                aria-pressed={c.voted}
                disabled={busy}
                onClick={() => vote(c)}
              >
                ↑ {c.votes}
              </button>{" "}
              <button
                onClick={() => {
                  open(c.id);
                  add(false);
                  window.scrollTo({ top: 0 });
                }}
              >
                Open ↗
              </button>
            </article>
          ))}
      </div>
    </main>
  );
}
