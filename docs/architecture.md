# Last Drop Lab · repository map

What is planned next is in [plan.md](plan.md) and [phases.md](phases.md).

## Included today

```text
lastdroplab/
├── apps/
│   ├── web/                       Next.js + TypeScript
│   │   ├── app/                   Pages: home, c/[id]/[station], makers, me, review, submit, u, how, login, verify, reset, unsubscribe
│   │   ├── components/            Shell, Board
│   │   ├── features/workbench/    Brief, Test (paired trials), Results, Discuss, reviewer tools
│   │   ├── lib/                   Typed API client, auth, server-side fetches
│   │   └── e2e/                   Playwright tests
│   └── api/                       FastAPI + SQLAlchemy Core
│       ├── lab/                   auth, challenges, experiments, scoring, review, discussion, profiles, digest, mail, storage, seed
│       ├── migrations/            Alembic revisions
│       └── tests/
├── catalog/challenges.json        79 stable numeric seed IDs
├── infra/                         Dev database, production compose, Dockerfiles, Caddyfile
├── reference/                     Design prototypes, the Studio blueprint and the studio kit
└── docs/
```

## Ownership and data flow

FastAPI is the sole writer. Next.js renders pages and forwards `/api/v1/*` to it. Credentials and score calculation stay on the API. The catalogue seeds missing IDs once; an existing method or unit changes only through a new protocol version.

Votes show interest and never affect measured scores. Rankings are split by protocol version and evidence class. An independent repeat must come from a different maker, and a reviewer cannot verify their own run.

## Planned paths

Add each when it has working code and tests. The phase numbers refer to [phases.md](phases.md).

| Path | Phase | Responsibility |
| --- | --- | --- |
| apps/web/features/studio/ | 2 | The creation form, drafts, forks and diagrams |
| apps/api/lab/studio.py | 2 | Drafts, revisions, fork lineage, proposal validation |
| apps/api/lab/templates.py | 3 | Registry of reviewed templates, bounds and scorers |
| experiments/ | 3 | Versioned templates and fixtures, starting with the cup model |
| apps/web/app/research/ | 4 | The research shelf |
| apps/api/lab/compute.py | 5 | Quotes, quota, reservations, ledger |
| apps/worker/ | 5 | Separate process: queue, provider lifecycle, settlement |
| packages/scoring/ | When the worker needs the scorer | Shared pure-Python metrics; until then scoring stays in `lab/scoring.py` |
| crates/ | After profiling | Rust kernels, only if a measured need appears |
