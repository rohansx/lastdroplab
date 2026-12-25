# Architecture

How the code is laid out and who owns what. Behaviour is in [spec.md](spec.md); planned work is in [phases.md](phases.md).

## Shape

```text
Browser ── Next.js (apps/web) ── /api/v1/* ── FastAPI (apps/api) ── Postgres
                                                   ├── evidence files: disk or S3-compatible bucket
                                                   └── SMTP: confirmation, reset, digest
```

In production Caddy is the only public entrance and sends `/api/*` straight to the API.

FastAPI is the only writer. Credentials, permissions and scores stay there. Next.js renders pages and link previews. The browser may preview a score, but the server computes the one that is kept.

## Repository

```text
apps/web/
  app/                  pages, link-preview images, style.css
  components/           Shell, Board, Signals (vote, follow, save), RunLine, TapFigure
  features/lab3d/       3D test page: browser physics (Rapier), our own water engine, the scenes, wishes in plain words
  features/workbench/   the four stations, desk, model panel, 3D viewer, reviewer tools
  features/sketch/      scene.ts (types, registry, validation), templates.tsx (drawings), SketchFigure.tsx
  lib/                  typed API client, auth, server-side fetches
  e2e/                  Playwright, desktop and a 360 px phone
apps/api/
  lab/                  one module per area, below
  migrations/           Alembic, applied at startup
  tests/
catalog/                challenges.json, revisions.json (protocol v2 changes), scenes.json (drawings), starters.json (fair tests)
infra/                  dev database, production compose, Dockerfiles, Caddyfile
reference/              design prototypes, Sketch Engine guide, logo files
docs/
```

| API module | Owns |
|---|---|
| `auth`, `deps`, `mail` | Accounts, sessions, roles, rate limits, outgoing mail |
| `challenges` | Catalogue, drafts, forks, votes, follows, saves |
| `experiments` | Protocols, designs, revisions, evidence, runs, rankings |
| `scoring` | Pure score calculation, no database |
| `templates` | Reviewed models and allowed drawing scenes |
| `planner` | A question in, a checked draft plan out; and the AI spending record |
| `compute`, `worker` | Quotes, limits and budget; and the separate process that runs, stops and settles jobs |
| `review`, `discussion` | Publishing, decisions, reports, audit, comments |
| `profiles`, `digest` | Notebook, profiles, credit, findings, numbers, update emails |
| `storage`, `seed`, `db` | Files, demo data, tables and catalogue seeding |

## Choices worth knowing

- **Seeding is safe to repeat.** Startup adds missing challenges and drawings. A revision from `revisions.json` applies only if the challenge is still on the version before it, so a reviewer's own change is never overwritten.
- **Rate limits live in the database** with their own connection pool, so several API processes share them.
- **The digest runs in its own process** and claims each update before mailing it, so nothing is sent twice.
- **A compute job is one row.** It is the reservation, the queue entry and the ledger line, so they cannot disagree. An unsettled job counts at its full cap.
- **Two lists must match:** drawing templates in `scene.ts` and in `templates.py`. The API's list decides.

## Planned paths

| Path | Phase | Responsibility |
|---|---|---|
| private repository | 6, 7 | The E2B provider, its image builds and the Claude planner (working); reconciliation (to do) |
