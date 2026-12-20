# EMERGE-AI

An emergency dispatch simulator for Pune. Submit a test incident, follow a unit on the map, and see how an assignment changes the operator dashboard.

**Simulation only.** This application cannot contact emergency services. Use synthetic reports, test images and mock locations. The external image classifier and routing server are separate services.

## Try the workflow

1. Sign in at `/login` with **Operator ID** and `ADMIN-001`. Use the local seed password you chose during setup.
2. Open the dispatch dashboard. A fresh seed creates five assignments across ambulance, fire and police units. Inspect the assigned unit and its status timeline.
3. Open a second browser profile and sign in as `AMB-001` to compare the vehicle view with the admin overview. The seed also includes `HOSP-001`, `FB-001` and `PU-001`.
4. Use the admin demo controls to simulate movement. Watch for updates on the map and stop the simulation when done.

## Architecture

```mermaid
flowchart TD
  A[Public SOS form] --> B[Express API]
  C[Operator dashboard] -->|Authenticated requests| B
  B -->|Accident and fire images| D[External classifier]
  D -->|Validated result| E[Incident clustering]
  B -->|Manual crime report| E
  E --> F[Dispatch service]
  F --> G[(PostgreSQL via Prisma)]
  F --> H[OSRM or straight-line estimate]
  F --> I[Socket.IO]
  I -->|Live updates| C
```

| Component | Implementation |
| --- | --- |
| Dashboard | React, TypeScript, Zustand, Leaflet and Vite with lazy-loaded routes |
| API | Express 5, JWT authentication, bcrypt, role and unit checks |
| Storage | PostgreSQL, 15 Prisma migrations and a Pune demo seed |
| Live updates | Authenticated Socket.IO connections with server-assigned unit rooms |
| Incident handling | Nearby report grouping, unit assignment, reassignment and status history |

## Local setup

Use Node.js 24, npm and Docker Compose. The Compose file runs only PostgreSQL and binds it to loopback. An existing disposable PostgreSQL database also works if you change `DATABASE_URL`.

```sh
git clone https://github.com/mohitgthb/EMERGE-AI.git
cd EMERGE-AI
docker compose up -d --wait
cd backend
cp .env.example .env
```

Set **JWT_SECRET** in `backend/.env` to a fresh random value of at least 32 characters. Generate one with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Set **SEED_PASSWORD** to a different local-only password of at least 12 characters. Reseeding resets demo operator passwords. Keep both values private.

```sh
npm ci
npm run db:generate
npm run db:migrate
npm run db:seed-pune
npm start
```

In a second terminal, from the repository root, start the dashboard.

```sh
cd frontend
npm ci
npm run dev
```

Visit [localhost:8080](http://localhost:8080). The API listens on port 5000. Check [liveness](http://localhost:5000/health/live) and [database readiness](http://localhost:5000/health/ready). A different frontend origin must be in `FRONTEND_URLS`. Set `VITE_API_URL` and `VITE_SOCKET_URL` before building for a different API host.

## Integration behavior

- **Image analysis** uses `POST /api/sos/verify` with multipart fields `emergencyImage`, `latitude`, `longitude` and `emergencyType`. The API checks coordinate ranges and JPEG, PNG or WebP signatures up to 5 MiB. Accident and fire reports call `POST /analyze` on `AI_API_URL` with field `file`. A valid response includes boolean `accident_detected` and `fire_detected` flags and numeric `confidence` from 0 to 1. Missing or malformed results return HTTP 503 without creating an incident. Crime reports follow a manual path.
- **Routing** uses `OSRM_BASE_URL`. If routing fails, the service reports straight-line distance with no travel time or road geometry.
- **Retries** apply only to GET requests after network errors or HTTP 502–504. A timed-out submission can have an unknown outcome. Check the dashboard before resubmitting.
- **Access** requires operator credentials for incident lists, media and live events. Admin credentials are required for simulation controls and camera management.

## Python inference service

The FastAPI source is in `model/inference/api_server.py`. Trained weights are separate. The included image analyzer reports accidents and currently returns `fire_detected=false`. Use an additional fire-capable model before demonstrating fire recognition. The seeded dashboard works without inference.

For server-to-server callbacks, set the same random **INFERENCE_KEY** (at least 32 characters, distinct from JWT_SECRET) in the API environment and the Python process environment. Set **BACKEND_URL** in the Python process to a trusted API origin reachable from that process. It defaults to `http://localhost:5000`. Use HTTPS outside local development. Restrict network access to the inference service. The service key only authorizes detection and density updates. Without it these routes require administrator authentication. Older local scripts that call protected API routes also need operator credentials.

## Verification

From the repository root, with dependencies installed and the Prisma client generated, run the following checks.

```sh
npm --prefix backend test
npm --prefix frontend run typecheck
npm --prefix frontend test
npm --prefix frontend run build
```

The backend skips database integration tests by default. For the full suite, use a dedicated seeded test database. Run `INTEGRATION=1 npm test` from `backend` with `DATABASE_URL` and `SEED_PASSWORD` exported in the shell. The CI workflow uses a disposable PostgreSQL service.

## Deployment boundaries

The demo assumes one API process, trusted operators and same-site frontend and API origins. Uploaded images live on local disk and rate limits are per process. Session tokens persist in browser storage. Some live events are shared across authenticated operators.

Before using sensitive data, implement per-incident access controls and token revocation, validate and re-encode media, define retention and deletion policies, and protect storage and backups. A multi-instance deployment also needs shared rate limits, coordinated background jobs and a Socket.IO adapter. Validate external models, dispatch concurrency, recovery and operator procedures independently before considering operational use.
