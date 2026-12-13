# Production Deployment Guide

SeatCue deploys cleanly across three managed tiers:

1. **Database on Supabase** — PostgreSQL 16 via the IPv4 Session Pooler (`port 5432`) with TLS.
2. **Backend (`apps/api`) on AWS** — Express 4 REST API running on ECS Fargate, AWS App Runner, or EC2 Docker behind HTTPS termination.
3. **Frontend (`apps/web`) on Vercel** — React 19 + Vite SPA served globally with React Router fallback rewrites and immutable `/assets/*` caching.

See [`.env.production.example`](../.env.production.example) for the exact separation between **Vercel build-time variables** and **AWS runtime secrets**.

---

## 1. Database on Supabase

1. Create a new Supabase project and copy the **Session Pooler** connection string (IPv4, port `5432`) from **Project Settings -> Database -> Connection string**:

   ```text
   postgresql://postgres.<project-ref>:[YOUR-DB-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require
   ```

   - **Why Session Pooler (port `5432`)**: Direct `db.<project-ref>.supabase.co` hosts are IPv6-only by default, whereas standard AWS App Runner / ECS / EC2 VPC egress uses IPv4. Port `5432` (session mode) also supports full `pg` transactional semantics and schema migrations reliably.
   - **TLS / SSL**: `apps/api/src/db/pool.ts` (`buildPgConnectionConfig`) automatically enables TLS for `*.pooler.supabase.com`, `*.supabase.co`, and `sslmode=require` (normalizing `uselibpqcompat=true` for `pg-connection-string`).

2. Apply SQL migrations (`001_init.sql`, `002_event_coordinates.sql`, etc.) and seed the initial admin account before routing live traffic. You can run these against `DATABASE_URL` from a secure CI runner, bastion, or one-off AWS ECS task after building `apps/api`:

   ```bash
   DATABASE_URL="postgresql://postgres.<project-ref>:[YOUR-DB-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require" \
     node apps/api/dist/db/migrate.js

   DATABASE_URL="postgresql://postgres.<project-ref>:[YOUR-DB-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require" \
     ADMIN_EMAIL="admin@your-domain.com" \
     ADMIN_PASSWORD="your-strong-admin-password" \
     node apps/api/dist/db/seedAdmin.js
   ```

   > **Note:** `apps/api/package.json` also provides `db:migrate:prod` (`node dist/db/migrate.js`) and `db:seed:prod` (`node dist/db/seedAdmin.js`) inside `apps/api`. Both scripts are idempotent: `migrate.js` skips versions already recorded in `schema_migrations`, and `seedAdmin.js` upserts `ADMIN_EMAIL` with `Argon2id`.

---

## 2. Backend (`apps/api`) on AWS

### Required Runtime Environment Variables

Configure these in AWS Secrets Manager / Parameter Store / service environment settings (never commit `.env` or place backend secrets in Vercel):

- `NODE_ENV=production` (`RESERVATION_ONLY` is automatically ignored in production)
- `PORT=4000`
- `HOST=0.0.0.0`
- `TRUST_PROXY=1` (when behind a single ALB / App Runner / reverse-proxy hop so `express-rate-limit` reads client `X-Forwarded-For` accurately)
- `DATABASE_URL` (Supabase Session Pooler URL above)
- `CORS_ORIGIN=https://your-app.vercel.app` (update after deploying Vercel; supports comma-separated origins such as `https://your-app.vercel.app,https://seatcue.your-domain.com`)
- `JWT_SECRET` (random secret, minimum 32 characters)
- `JWT_ISSUER=seatcue-api`
- `JWT_AUDIENCE=seatcue-web`
- `JWT_EXPIRES_IN_SECONDS=3600`
- `ADMIN_EMAIL` & `ADMIN_PASSWORD` (used by `seedAdmin.js`)
- `RAZORPAY_KEY_ID` & `RAZORPAY_KEY_SECRET` (required for paid event checkout in production)

### Health Check Endpoints

| Purpose | Endpoint | Behavior |
|---|---|---|
| **ALB / Target Group / App Runner Readiness** | `GET /api/health` (or `GET /health`) | Executes PostgreSQL `SELECT 1`. Returns `200` when connected or `503` when DB is unreachable, with `Cache-Control: no-store`. `/api/health` returns `{ ok, status, service, database, latencyMs, uptimeSeconds, razorpayConfigured, timestamp }`; `/health` returns `{ ok: true }` / `{ ok: false }`. |
| **Container Liveness** | `GET /health/live` (or `GET /api/health/live`) | Zero-DB process liveness probe returning `200 { ok: true, status: "alive", service: "seatcue-api", uptimeSeconds, timestamp }`. Use this for Docker/ECS container `healthCheck` so transient DB blips do not cause container restart loops while the ALB drains traffic via `/api/health`. |

### Deployment Options

#### Option A: AWS App Runner

1. Connect the repository to AWS App Runner (using the root [`apprunner.yaml`](../apprunner.yaml) on `nodejs22`, port `4000`) or deploy a container image built from [`apps/api/Dockerfile`](../apps/api/Dockerfile) via Amazon ECR.
2. Add the runtime environment variables and secrets listed above.
3. Configure the App Runner health check protocol to **HTTP** on `/api/health` (or `/health`), port `4000`.
4. Attach a custom HTTPS domain (for example `https://api.your-domain.com`) or use the generated `*.awsapprunner.com` HTTPS URL.

#### Option B: AWS ECS Fargate + Application Load Balancer (ALB)

1. Build and push the multi-stage Docker image from the repository root:

   ```bash
   docker build -f apps/api/Dockerfile -t seatcue-api:latest .
   ```

2. Push the image to Amazon ECR and create an ECS Task Definition (port `4000`, `HOST=0.0.0.0`, `TRUST_PROXY=1`, secrets from Secrets Manager):
   - **Container healthCheck**: `CMD-SHELL` probing `http://127.0.0.1:4000/health/live` (liveness).
3. Create an ALB Target Group on port `4000` (HTTP) behind an HTTPS (`443` ACM certificate) ALB listener:
   - **Target Group health check path**: `/api/health` (DB-backed readiness, expects `200`).
4. Run a one-off ECS task (using the same image and env vars) to execute `node apps/api/dist/db/migrate.js` and `node apps/api/dist/db/seedAdmin.js` before scaling the service.

#### Option C: AWS EC2 + Docker

1. Install Docker on the EC2 instance and build/run [`apps/api/Dockerfile`](../apps/api/Dockerfile) with `--env-file /etc/seatcue/api.env -p 127.0.0.1:4000:4000`.
2. Terminate TLS with an ALB, Caddy, or Nginx reverse proxy forwarding to `http://127.0.0.1:4000` with `X-Forwarded-For` (`TRUST_PROXY=1`).
3. Run migrations and admin seeding inside the container or via `docker exec`:

   ```bash
   docker exec <container> node apps/api/dist/db/migrate.js
   docker exec <container> node apps/api/dist/db/seedAdmin.js
   ```

---

## 3. Frontend (`apps/web`) on Vercel

### Project Configuration

Two Vercel configurations are included so either Root Directory choice works cleanly:

- **Recommended — Root Directory = `apps/web`**: uses [`apps/web/vercel.json`](../apps/web/vercel.json) (`framework: "vite"`, `buildCommand: "npm run build"`, `outputDirectory: "dist"`).
- **Alternative — Root Directory = `.` (repository root)**: uses [`vercel.json`](../vercel.json) (`framework: "vite"`, `installCommand: "npm ci"`, `buildCommand: "npm run build -w apps/web"`, `outputDirectory: "apps/web/dist"`).

Both configurations include:
- **SPA fallback rewrite**: `{ "source": "/((?!assets/).*)", "destination": "/index.html" }` so hard-refreshing React Router routes (`/events`, `/bookings`, `/payment`, `/login`, `/register`, `/admin/events`, `/admin/bookings`, etc.) never returns `404`, while missing `/assets/*` files are not masked by `index.html`.
- **Caching & security headers**: `Cache-Control: public, max-age=31536000, immutable` on `/assets/(.*)` and `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `X-Frame-Options: DENY` on `/(.*)`.

### Environment Variables & CORS Sync

1. In **Vercel -> Project Settings -> Environment Variables**, set:

   ```text
   VITE_API_URL=https://api.your-domain.com/api
   ```

   (`resolveBaseUrl` in [`apps/web/src/api/client.ts`](../apps/web/src/api/client.ts) trims whitespace and trailing slashes automatically. All external frontend resources — Google Fonts, OpenStreetMap tiles, and Razorpay Checkout — use `https://` to prevent mixed-content blocks.)

2. Trigger a production deployment on Vercel and copy the assigned HTTPS origin (e.g., `https://your-app.vercel.app`, plus any custom domain).
3. Update `CORS_ORIGIN` on the AWS backend to match the Vercel origin(s) (e.g., `https://your-app.vercel.app,https://seatcue.your-domain.com`) and redeploy/reload the AWS service.

---

## 4. Post-Deploy Verification Checklist

1. **API liveness & readiness**:
   - `GET https://api.your-domain.com/health/live` returns `200` (`status: "alive"`).
   - `GET https://api.your-domain.com/api/health` returns `200` (`status: "healthy"`, `database: "connected"`).
2. **SPA routing & static assets**:
   - Visit `https://your-app.vercel.app/` and confirm events load on the landing page and Leaflet map.
   - Hard-refresh `/events`, `/bookings`, `/login`, and `/admin/events` and confirm the SPA loads without `404`.
   - Request `/assets/does-not-exist.js` and confirm it returns `404` rather than `index.html`.
3. **End-to-end smoke check**:
   - Sign in with the seeded admin account, create a test event (or inspect Razorpay config), register an attendee account, and confirm bookings and cancellations persist in Supabase.
