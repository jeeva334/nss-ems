# Cloud deployment guide

This repository uses a React/Vite frontend on Cloudflare Pages, a FastAPI backend on Render, and PostgreSQL on Supabase. The backend reads `DATABASE_URL` at runtime. It accepts the Supabase Session Pooler URL, selects the installed psycopg 3 driver, and requires SSL for Supabase hosts.

## Supabase PostgreSQL

1. In the Supabase dashboard, open **Connect** and copy the **Session pooler** connection string. Session mode uses the shared pooler host and port `5432`; it is suitable for a persistent backend on IPv4-only hosting such as Render.
2. Set that value as `DATABASE_URL` in the Render service's environment. Keep it private. The backend normalizes `postgres://` or `postgresql://` to `postgresql+psycopg://` and enforces `sslmode=require` for Supabase hosts.
3. For a local connection check, put the URL only in `backend/.env`, then run the read-only check in [Production checks](#production-checks). Do not paste it into source, issue comments, logs, or the frontend.
4. The application uses SQLAlchemy 2 with a small client-side connection pool (`DB_POOL_SIZE=2`, `DB_MAX_OVERFLOW=1` in the Render Blueprint) and `pool_pre_ping`. The pooler also manages its own server-side connections.

Supabase's current [connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) documents Session mode, SSL, and endpoint details. The Session Pooler supports prepared statements. Do not use the transaction pooler URL/port for this persistent service.

## Environment variables

`backend/.env.example` documents local settings. `frontend/.env.example` documents the public build-time API setting. Real values belong in ignored local `.env` files or provider dashboards.

| Variable | Where | Value |
| --- | --- | --- |
| `DATABASE_URL` | Render and optionally `backend/.env` | Supabase Session Pooler URL; keep secret |
| `APP_ENV` | Render | `production` |
| `SECRET_KEY` | Render | Render generated value; keep secret |
| `EMPLOYEE_PII_ENCRYPTION_KEY` | Render | 64 random hexadecimal characters; keep secret and retain a secure backup |
| `CORS_ORIGINS` | Render | Exact Cloudflare Pages origin(s), comma-separated, no paths or trailing slash |
| `COOKIE_SAMESITE` | Render | `lax`; the Pages proxy makes the API same-origin |
| `FRONTEND_BASE_URL` | Render | Cloudflare Pages origin used in invitation links |
| `EMAIL_PROVIDER` | Render | `resend` |
| `RESEND_API_KEY` | Render | Resend API key; keep secret |
| `EMAIL_FROM` | Render | Sender address on a domain verified with Resend |
| `BACKEND_URL` | Cloudflare Pages variables (runtime) | `https://<render-service>.onrender.com` (no `/api/v1`). Do **not** set `VITE_API_URL` |

The Render Blueprint generates `SECRET_KEY` and prompts for secret values. For an already-created Render service, add or update variables under **Environment** in the Render dashboard; Blueprint `sync: false` values are not re-prompted when syncing an existing service. Never put real credentials in `render.yaml` or commit an `.env` file.

## Render backend

The repository root contains `render.yaml` and `Dockerfile`. The existing service uses the Docker runtime, installs `backend/requirements.txt`, runs Alembic migrations at container startup, and starts `uvicorn app.main:app` on `0.0.0.0:${PORT:-10000}` with proxy headers. Its health check uses `/api/v1/health/live`.

1. In Render, create or update a Blueprint connected to this GitHub repository and select its root `render.yaml`.
2. Set `DATABASE_URL`, `EMPLOYEE_PII_ENCRYPTION_KEY`, `RESEND_API_KEY`, and `EMAIL_FROM` when prompted. Set `CORS_ORIGINS` and `FRONTEND_BASE_URL` after the Cloudflare Pages URL is known.
3. Confirm `COOKIE_SAMESITE=lax`. `COOKIE_SECURE` defaults to true in production.
4. Review the pending migration list and confirm the target database and current schema before the first deploy. The configured container command runs `alembic upgrade head` on startup; that changes schema. Do not point it at a database with unreviewed tables or records.
5. After deployment, check Render logs for startup/configuration errors. Application error handlers avoid returning database details to API clients.

For an existing database, first inspect migration state with `cd backend` then `python -m alembic current` and `python -m alembic history`. The read-only SQL preview is `python -m alembic upgrade head --sql`. Run `python -m alembic upgrade head` only when the target and migration changes have been reviewed. Do not run the test suite against a production database: its fixture intentionally downgrades and truncates tables.

## Cloudflare Pages frontend

The frontend lives in `frontend/`. Configure Pages with:

| Setting | Value |
| --- | --- |
| Root directory | `frontend` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Node.js version | `frontend/.node-version` pins `22.23.4` |
| Runtime variable | `BACKEND_URL=https://<render-service>.onrender.com` |

Node 22.12 or later is required by the pinned Vitest version; use the repository's `.node-version` locally and in Pages builds.

Import the existing GitHub repository in **Workers & Pages → Create application → Pages → Import an existing Git repository**. Choose the production branch used by the repository. Pages builds on pushes and can create preview deployments for pull requests. `VITE_API_URL` is included in the public JavaScript bundle: it must contain only the API origin/path and never a password, database URL, or API secret.

`frontend/functions/api/[[path]].js` forwards `/api/*` to `BACKEND_URL`, so the browser only talks to the Pages domain. Pages serves `index.html` for React Router paths automatically (no `_redirects` or `404.html`). Redeploy after changing variables.

After Pages creates the site, set its exact origin (for example `https://<project>.pages.dev`) in Render's `CORS_ORIGINS` and `FRONTEND_BASE_URL`. Include every production custom domain in `CORS_ORIGINS`, comma-separated. Cross-site cookies can be blocked by some browser privacy settings; test sign-in in the target browsers. A custom frontend and API domain under the same registrable site can avoid third-party-cookie restrictions.

## GitHub integration

Keep the repository connected to GitHub for both services. Render reads the root `render.yaml` and Dockerfile; Cloudflare Pages reads the `frontend/` project. Do not commit `backend/.env`, `frontend/.env`, `.env.*`, database dumps, or generated secrets. The existing `.gitignore` excludes environment files while allowing `.env.example` files. Before pushing, run `git status --short` and check that no real `.env` is staged.

If a real credential was ever committed, removing the file in a later commit does not erase Git history: rotate that credential and follow GitHub's guidance for purging exposed secrets.

## Database migrations

Migrations are in `backend/migrations/versions/` and are driven by Alembic. Models remain in `backend/app/models/`; do not create tables by calling `Base.metadata.create_all()` in production.

The existing forward migrations copy `clients.status` into `is_active` and copy the legacy `clients.zone` value to `zone_id` before removing those old columns. Review those mappings against any existing data before upgrading a populated database.

Read-only inspection:

```sh
cd backend
python -m alembic current
python -m alembic history
python -m alembic upgrade head --sql
```

Apply reviewed migrations to the configured database:

```sh
cd backend
python -m alembic upgrade head
```

The Docker startup command already applies migrations on Render. Take a database backup and review each migration before a production rollout. Alembic migration commands can change schema; never use the test suite or its `downgrade base` fixture on production.

## CORS and authentication

Set `CORS_ORIGINS` to exact browser origins such as `https://<project>.pages.dev` and any custom frontend origin. Do not include `/api/v1` or a trailing slash. The API allows credentialed requests, so wildcard origins are not appropriate. The frontend sends requests with credentials; the API uses HttpOnly session cookies and CSRF headers for state-changing requests.

With the Pages proxy, use `COOKIE_SAMESITE=lax` and HTTPS. If login succeeds but later requests appear unauthenticated, inspect browser cookie/privacy settings and confirm the Pages origin, CORS list, and cookie attributes match.

## Production checks

Run these checks without printing `DATABASE_URL`:

1. Backend configuration/import: from `backend/`, activate the virtual environment and run `python -c "from app.main import app; print(app.title)"`.
2. Database connectivity: from `backend/`, run `python -c "from sqlalchemy import text; from app.db.session import engine; c=engine.connect(); print(c.execute(text('SELECT 1')).scalar()); c.close()"`. The expected result is `1`; this query does not change data.
3. Liveness and readiness: `GET https://<render-service>.onrender.com/api/v1/health/live` should return `200`; `/api/v1/health/ready` should return `200` with the database up.
4. Pages: load the deployed root and refresh a nested route. In browser developer tools, confirm requests go to `/api/v1` on the Pages domain, cookies are sent, and no secret appears in JavaScript or network URLs.
5. Authentication: sign in with a test account, confirm the HttpOnly session cookie and CSRF behavior, then sign out. Use an account intended for production and avoid sending test invitations to real recipients.

The local database check proves connectivity only from the machine where it runs. It does not prove Render can connect; verify `/health/ready` on the deployed service separately. This repository's backend test fixtures downgrade the configured test database and truncate tables, so inspect the test configuration and use an isolated disposable database before running `pytest`.

## Common deployment errors

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `No module named psycopg2` | Generic PostgreSQL URL selected SQLAlchemy's default psycopg2 driver | The backend normalizes PostgreSQL URLs to `postgresql+psycopg`; keep `psycopg[binary,pool]` installed |
| `ssl off` / `no pg_hba.conf entry` | SSL was not required by the client | Use the Supabase Session Pooler URL; the backend enforces `sslmode=require` for Supabase hosts |
| `Tenant or user not found` / authentication failure | Wrong pooler username, project reference, password, or rotated database password | Copy the Session Pooler string again from Supabase and update Render's `DATABASE_URL` without exposing it |
| Connection timeout | Incorrect host/port, paused/unavailable database, or network restriction | Confirm the copied pooler host and port `5432`, then test `/health/ready` and the local read-only connection |
| Alembic says a table already exists | Existing schema is not represented by the expected Alembic version | Stop deployment; inspect schema and migration state before stamping or migrating |
| Browser CORS error | Pages origin is missing or malformed in `CORS_ORIGINS` | Add the exact HTTPS origin, with no path or trailing slash, and redeploy/restart Render |
| Login cookie is absent | Site opened over HTTP, or `VITE_API_URL` points straight at Render | Use the HTTPS Pages URL and remove `VITE_API_URL` |
| React Router route returns 404 on refresh | A `404.html` was added to the build | Remove it |
| Invite email is rejected | Sender domain is not verified or Resend variables are missing | Set a valid `RESEND_API_KEY` and matching `EMAIL_FROM` in Render |
