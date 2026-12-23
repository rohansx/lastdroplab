# Last Drop Lab

A local development starter for an everyday engineering community. One React client, one Python API, one shared catalogue. The HTML prototype is preserved separately and uses its own browser storage.

## Quick start

Use Python 3.12, Node 24 and npm. Run commands from the unpacked last-drop-lab directory in two terminals. The examples use a POSIX shell.

### Terminal 1 — API

```sh
python3 -m venv .venv
source .venv/bin/activate
cd apps/api
python -m pip install -r requirements.txt
python -m uvicorn lab.main:app --reload --host 127.0.0.1 --port 8000
```

The first start creates a local SQLite database and inserts the 79 starter challenges. Visit http://127.0.0.1:8000/docs for the API explorer. On Windows activate with .venv/Scripts/Activate.ps1.

### Terminal 2 — website

```sh
cd apps/web
npm ci
npm run dev -- --hostname 127.0.0.1
```

Open http://127.0.0.1:3000. Next proxies /api/v1 to FastAPI. Open the spoon challenge, choose Test, record a comparison and inspect Results. Try a comment and vote in a separate private window to see a second visitor. Reload the board to refresh contributions.

## Optional development database

From the root run `docker compose -f infra/compose.yaml up -d --wait`. In terminal 1 before starting the API, set `export DATABASE_URL=postgresql+psycopg://lab:localonly@127.0.0.1:5434/lab`. These credentials are for a local sandbox only. Switching databases does not migrate SQLite data. Use a single API instance while bootstrap creates tables. Introduce Alembic migrations before sharing a persistent deployment.

## Checks

- In apps/api with the virtual environment active run `python -m unittest discover -s tests`. Tests default to temporary SQLite. TEST_DATABASE_URL must point to an empty disposable database because tests write records.
- In apps/web run `npm run build` and `npm run check`.
- To view the earlier standalone prototype open reference/Last_Drop_Lab.html directly. It does not sync to FastAPI.

## Scope

This is a fresh starter, separate from the deployed Worker and D1 site. No private user activity is bundled. The React example has a searchable catalogue, an isometric CSS workbench, submission form, anonymous votes, comments and simple before/after results. Some older prototype UX, including the tap animation and My Lab, remains in the reference file. The workbench is a 2D navigation surface. No actual 3D assets or simulation services ship here.

Use locally. Anonymous cookies are easy to reset and unsuitable for judging contests. Before public exposure add verified accounts, authorisation, moderation, secure cookies, abuse limits, CSRF checks, migrations and backups. Treat reported results as unverified. See docs/architecture.md for the expansion plan.
