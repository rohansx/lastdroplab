# Last Drop Lab

Small problems. Big experiments. A community site where people post everyday annoyances, test a fix with paired trials, and see whether someone else can repeat the result.

- `apps/web` is the Next.js client (React 19, plain CSS).
- `apps/api` is the FastAPI service (SQLAlchemy Core, Postgres or SQLite).
- `catalog/challenges.json` holds the 80 starter challenges.
- `reference/` holds the design prototypes, the Sketch Engine guide and the logo files.

## Documentation

| Document | What it covers |
|---|---|
| [docs/product.md](docs/product.md) | Who it is for, the workbench, the community loop |
| [docs/spec.md](docs/spec.md) | Rules, scoring, API, limits, and differences from the original proposal |
| [docs/architecture.md](docs/architecture.md) | Code layout and ownership |
| [docs/plan.md](docs/plan.md), [docs/phases.md](docs/phases.md) | What comes next, and what is built so far |
| [docs/open-source.md](docs/open-source.md) | What is open, what is private, and why |

## Run it locally

Needs Python 3.12+, Node 24 and Docker (for Postgres). Without `DATABASE_URL` the API falls back to a local SQLite file.

```sh
docker compose -f infra/compose.yaml up -d --wait     # Postgres on 127.0.0.1:5434
cp infra/dev.env.example infra/dev.env                # local settings, including the demo password

python3 -m venv .venv && source .venv/bin/activate
pip install -r apps/api/requirements.txt
cd apps/api
set -a; source ../../infra/dev.env; set +a
python -m lab.seed                                    # optional: demo accounts, runs and comments
python -m uvicorn lab.main:app --reload --host 127.0.0.1 --port 8010
```

```sh
cd apps/web
npm ci
npm run dev -- --hostname 127.0.0.1                   # http://127.0.0.1:3000
```

Next proxies `/api/v1/*` to `API_URL` (default `http://127.0.0.1:8010`). The API explorer is at http://127.0.0.1:8010/docs.

The seed creates `host` (admin), `editor` (reviewer), `asha`, `ravi` and `mei`. Sign in with `<handle>@lastdroplab.test` and the `LDL_SEED_PASSWORD` from your env file. The first account that signs up with `LDL_ADMIN_EMAIL` becomes the admin, so register it yourself before anyone else can reach the site.

## Settings

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | SQLAlchemy URL. Defaults to a SQLite file, `lab.db`, in the directory the API starts from. |
| `LDL_ADMIN_EMAIL` | Signing up with this email grants the admin role, but only while the site has no admin. |
| `LDL_ORIGINS` | Comma-separated origins allowed to make state-changing requests (CSRF check). |
| `LDL_SEED_PASSWORD` | Password for the demo accounts. Only read by `lab.seed`. |
| `LDL_TESTING` | `1` turns off rate limits. Tests only. |
| `LDL_SECURE_COOKIES` | `1` marks the session cookie Secure. Set it whenever the site is served over HTTPS. |
| `LDL_ASSET_DIR` | Where evidence files are stored. Defaults to `apps/api/var/assets`. |
| `LDL_S3_BUCKET`, `LDL_S3_ENDPOINT` | Store evidence in a private S3-compatible bucket instead of on disk. Needs `pip install boto3` and the usual AWS credentials in the environment. |
| `LDL_SMTP_URL`, `LDL_MAIL_FROM` | Outgoing mail, for example `smtp://user:password@host:587`. Without it, emails are written to the API log instead of sent. |
| `LDL_OIDC_ISSUER`, `LDL_OIDC_CLIENT_ID`, `LDL_OIDC_CLIENT_SECRET` | Sign in through an OpenID Connect provider such as Keycloak instead of passwords kept here. Its callback is `<site>/api/v1/auth/oidc/callback`. The provider must confirm email addresses. `LDL_OIDC_PROVIDERS=google,github` adds buttons for providers set up there. |
| `LDL_TRUST_FORWARDED` | `1` only behind a proxy that overwrites `X-Forwarded-For`. Lets rate limits see each visitor's address. |
| `LDL_SITE_URL` | Public address of the website, used in emailed links. Defaults to `http://127.0.0.1:3000`. |
| `LDL_REQUIRE_VERIFIED` | `1` means only makers with a confirmed email can post, vote or comment, and the admin role is granted when `LDL_ADMIN_EMAIL` is confirmed rather than at sign-up. |
| `LDL_COMPUTE_DAILY_USD`, `LDL_COMPUTE_TOTAL_USD` | Most the whole site may spend on server runs, per UTC day and in total. Both default to 0, which keeps server runs off. |
| `LDL_COMPUTE_PROVIDER` | `module:Class` that `python -m lab.worker` uses to run jobs. Defaults to the worker's own machine. |
| `LDL_ENGINE` | Command that runs the physics engine for that default, for example `python /path/to/engine/run.py`. See [engine/README.md](engine/README.md). |
| `LDL_PLANNER`, `LDL_PLANNER_MONTHLY_USD` | Optional AI planner as `module:Class`, and the most it may spend each calendar month. Without both, the free built-in planner is used. |
| `API_URL` | Where the web app proxies API calls. |

## Checks

```sh
cd apps/api && python -m pytest -q          # API rules. TEST_DATABASE_URL may point at an empty disposable database
cd apps/web && npx tsc --noEmit && npm run build
cd apps/web && npm run e2e                  # Playwright, desktop and a 360 px phone, against a throwaway database
```

The browser tests start their own API (port 8011) and web server (port 3100). If Playwright's browser is not installed, either run `npx playwright install chromium` or point `PW_CHROME` at an existing Chromium binary.

## How the product works

- A challenge moves through draft, submitted, open, testing, replicated and archived. Reviewers publish briefs and define the measurement method.
- A run is a set of baseline and design readings taken in pairs. The server scores it; the browser never sends a score.
- A run is ranked only after a reviewer accepts it, with enough pairs and approved evidence. Rankings are kept per method version, and simulations and illustrations are never ranked with physical tests.
- A challenge becomes replicated when a different maker repeats the leading design under the same method and the result agrees. Disagreeing repeats stay visible as conflicts.
- Votes, follows and saves are separate. Votes never affect rankings. Credit on the Makers page comes from accepted results (1) and independent repeats (3).
- Uploaded evidence is checked by content, re-encoded to strip metadata, and hidden until the run is accepted.

## Sponsors and build sheets

An admin can attach a sponsor name and https link to a brief from "Reviewer tools" on its page. It is shown as a disclosed label with `rel="sponsored"`; it has no effect on review or rankings. Every saved design revision has a "Download build sheet" link: a JSON file with the settings a stranger needs to rebuild it. The cup challenge also exports a printable test block (STL, or OpenSCAD to edit).

## Update emails

`python -m lab.digest` (from `apps/api`, with the same environment as the API) emails each maker the updates they have not seen yet. Run it from cron, for example once a day. It only mails confirmed addresses, mails each update once, and every email has a one-click "Stop these emails" link. Makers can also switch it off in My notebook.

## Database changes

The schema is managed by Alembic and applied when the API starts. After changing a table in `lab/db.py`:

```sh
cd apps/api && alembic revision --autogenerate -m "what changed"    # then read the file it wrote
```

A database created before migrations existed is refused at startup; start from an empty one.

## Running it on a server

`infra/compose.prod.yaml` runs the whole site on one host: Postgres, the API, the website, a daily update-email job, and a Caddy proxy that gets the TLS certificate and is the only public entrance.

```sh
cp infra/prod.env.example infra/prod.env      # fill in the domain, database password, admin email and SMTP
docker compose -f infra/compose.prod.yaml --env-file infra/prod.env up -d --build
```

It turns on confirmed emails, secure cookies and per-visitor rate limits (Caddy overwrites `X-Forwarded-For`, so `LDL_TRUST_FORWARDED` is safe there). Point the domain's DNS at the host first. Both images build, and the stack has been started on a local port without TLS and smoke-tested (pages and API through the proxy). Certificate issue, real mail and sign-in over HTTPS are first exercised on a real host.

## Before a public launch

- Set `LDL_SMTP_URL`, `LDL_SITE_URL`, `LDL_REQUIRE_VERIFIED=1` and `LDL_SECURE_COOKIES=1`. Without SMTP, confirmation and reset links are only written to the API log, which is fine on a laptop and unsafe on a shared server.
- With `LDL_REQUIRE_VERIFIED` unset, the admin role goes to whoever first signs up with `LDL_ADMIN_EMAIL`, so register it yourself first.
- Sign-up still reveals whether an email is already registered.
- Bucket storage is tested with the real `boto3` client against a local S3-compatible server (`pip install -r apps/api/requirements-dev.txt`), not yet against a hosted bucket. Mail was checked against a local SMTP server (Mailpit). A remote mail server must offer TLS or sending is refused.
- Video evidence needs `ffmpeg` on the API host; it is used to remove location metadata. Without it only photos and models are accepted.
- Rate limits are stored in the database and shared between API processes. Put a reverse proxy in front that overwrites `X-Forwarded-For` (nginx: `proxy_set_header X-Forwarded-For $remote_addr`) and set `LDL_TRUST_FORWARDED=1`. Without both, the header is ignored and all visitors share one address for the per-address limits (5 sign-ups an hour, 40 sign-in attempts per 15 minutes for the whole site).
- `LDL_TESTING` must be unset in production. Only the exact value `1` turns it on; it disables rate limits and exposes sent emails to the test suites.
- A confirmation link only works while signed in to the account it was sent for. If someone else registered your address, use "Forgot your password?": it signs them out and hands the account to whoever reads the inbox.
- Only the spoon challenge has a 3D model, and it shows geometry only. The computed models are the cup's slip-or-tip formula, the wobbly-chair and cooling-chai formulas, the landing angles in the splash-free bowl, and three simulations: the square wheel, the speed bump and water in a braking tank. Nothing here simulates splashes or flight.

## Licence

Code: [AGPL-3.0](LICENSE). Challenges and written methods in `catalog/`: [CC BY 4.0](catalog/LICENSE.md). Bundled fonts: [Open Font License](apps/web/public/fonts/OFL.txt).
