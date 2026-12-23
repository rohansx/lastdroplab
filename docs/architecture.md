# Last Drop Lab · repository map

## Included today

```text
last-drop-lab/
├── apps/
│   ├── web/                     Next.js + TypeScript
│   │   ├── app/
│   │   │   ├── layout.tsx       Document and metadata
│   │   │   ├── page.tsx         Catalogue, voting and submissions
│   │   │   └── style.css        Original cream and orange palette
│   │   ├── features/
│   │   │   └── Workbench.tsx    Brief / Test / Results / Discuss
│   │   ├── lib/api.ts           Typed requests and response shapes
│   │   └── next.config.mjs      Same-origin development proxy
│   └── api/                     FastAPI + SQLAlchemy
│       ├── lab/
│       │   ├── main.py          HTTP routes, validation and visitor identity
│       │   └── db.py            Tables, engine and idempotent seed
│       ├── tests/test_api.py    Two-visitor integration test
│       └── requirements.txt
├── catalog/challenges.json      79 stable numeric seed IDs
├── infra/compose.yaml           Optional PostgreSQL
├── reference/Last_Drop_Lab.html Standalone design reference
├── docs/architecture.md
└── README.md                    Setup and checks
```

## Ownership and data flow

Keep FastAPI as the sole writer. Next.js renders pages and forwards requests. UI components use lib/api.ts. Keep credential handling and score calculation on the API. The catalogue seeds missing IDs once. Use a reviewed migration to change an existing method or unit.

| Request under /api/v1/challenges | Responsibility |
| --- | --- |
| GET or POST at collection root | Retrieve summaries with visitor vote state or create a brief |
| PUT or DELETE /{id}/vote | Set desired state with a unique challenge/visitor pair |
| GET /{id}/entries | Fetch runs and comments for this challenge |
| POST /{id}/comments | Add a trimmed text comment |
| POST /{id}/runs | Store nonnegative baseline, variant and method notes |

Seeded IDs are strings 1 through 79. Member submissions use UUIDs. Never use a display position as a foreign key. The current interface captures averages only. Votes indicate interest and never affect measured scores.

## Target layout as features grow

These are proposed paths. Add each when it has working code and tests.

| Path | When to add it | Responsibility |
| --- | --- | --- |
| apps/web/app/c/[id]/[station]/ | First beta | Shareable routes and tab navigation |
| apps/web/features/{catalog,community,workbench}/ | When splitting the page | Feature-specific hooks, views and component tests |
| apps/web/features/viewer/ | First GLB model | Lazy React Three Fiber viewer, orbit and zoom, accessible image fallback |
| apps/api/lab/modules/{accounts,challenges,votes,discussion,experiments,moderation}/ | Before public participation | Each owns router.py, schemas.py, service.py and repository.py where needed |
| apps/api/migrations/ | Before persistent shared data | Versioned Alembic revisions and data migration checks |
| packages/api-client/ | First contract change requiring sync | Generate TypeScript types from FastAPI OpenAPI. Check drift in CI |
| packages/scoring/ | First ranked experiment | Pure Python protocol validation, units and score fixtures |
| apps/worker/ | First long-running job | Python job consumer for previews, model checks and solver runs |
| experiments/spoon-splash/ | First validated experiment | Versioned protocol, sample input, geometry recipe and expected results |
| crates/physics-core/ | After profiling | Rust numeric kernels with deterministic tests |
| crates/physics-wasm/ | Only for browser compute | WASM bindings around the tested Rust core |
| tests/e2e/ | Before external beta | Browser tests for mobile, keyboard and two accounts |

## First vertical slice

1. Preserve the current SVG or CSS desk for navigation. Inside Test, load a spoon GLB only on request. Keep a still view and dimensions available. A visual change in tilt is illustrative.
2. Capture at least three paired readings in grams per physical run. Freeze the protocol version. Validate instrument precision, baseline and constraints. For the synthetic example 12, 10, 11 versus 7, 8, 6, expect 4 g less on average. A zero baseline has no percentage.
3. Store evidence in private object storage. Require owner permissions and review before public display. Keep rankings separated by protocol version and evidence class. Independent repeats must use a different verified member.
4. If solver runs become necessary, the API creates a job and returns an ID. A worker consumes allowlisted parameters, runs an isolated job with a time and resource budget, and stores results with solver and geometry versions. The browser polls status. Keep large files out of the queue.
5. Profile on real devices before adopting Rust. Consider Go only if an independently measured infrastructure bottleneck warrants another service.

## Migration from the private prototype

Snapshot the Worker site before any cutover. Import original challenge IDs, map user-submitted IDs, then reconcile counts and links. Keep anonymous activity separate from verified account data. Preserve historical averages as unranked results. Test rollback in staging and leave browser-only notes private. This archive performs no migration.
