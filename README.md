# 🚑 EMERGE-AI

**Emergency Response Management System with AI-powered dispatch and green corridor automation**

An intelligent emergency response system that automatically detects accidents, dispatches the nearest ambulance, selects the optimal hospital, generates navigation routes, and creates dynamic green corridors for ambulances in real-time.

---

## 🎯 Features

- ✅ **Automatic accident detection** via AI cameras or SOS triggers
- ✅ **Intelligent dispatch** - nearest ambulance + best hospital selection
- ✅ **Automatic route generation** using OSRM routing engine
- ✅ **Real-time GPS tracking** with live location updates
- ✅ **Dynamic green corridor** - traffic signals automatically turn green as ambulance approaches
- ✅ **Concurrent-safe operations** - atomic reservations prevent double-booking
- ✅ **Real-time updates** via Socket.IO for dashboards and control rooms

---

## 🏗️ Architecture

### System Actors

| Actor | Role |
|-------|------|
| **AI Camera / SOS Device** | Detects accidents and sends alerts to backend (backend-to-backend) |
| **Backend** | Express + Prisma + Socket.IO - stores events, dispatches resources, emits real-time updates |
| **Ambulance Device/App** | Sends periodic status + GPS updates from driver/vehicle |
| **Traffic Signal System** | State updated in DB and broadcasted via Socket.IO |
| **Dashboard/Control Room** | Frontend listening to Socket.IO events for real-time monitoring |

### Tech Stack

**Backend:**
- Node.js + Express
- Prisma ORM + PostgreSQL
- Socket.IO (real-time communication)
- OSRM (route generation)

---

## 🔄 End-to-End Flow

### 1️⃣ Accident Detected

**Caller:** AI camera system or SOS trigger service  
**Endpoint:** `POST /api/accidents`

**Request Payload:**
```json
{
  "latitude": 28.6139,
  "longitude": 77.2090,
  "severity": "HIGH",
  "detectedBy": "CAMERA",
  "confidence": 0.92,
  "cameraId": "CAM_12"
}
```

**Backend Actions:**
1. Validates required fields (`latitude`, `longitude`, `severity`, `detectedBy`)
2. Filters low-confidence detections (< 0.6) to prevent false positives
3. Creates `Accident` record in database
4. **Emits Socket.IO:** `"new_accident"` event with accident data

---

### 2️⃣ Automatic Dispatch Triggered

Immediately after accident creation, backend calls:
```javascript
autoDispatch(accident) // services/dispatchService.js
```

**Key Features:**
- **Idempotent:** Checks if dispatch already exists for this `accidentId`
- **Returns existing dispatch** if found (prevents duplicate/crash)

---

### 3️⃣ Resource Assignment (Ambulance + Hospital + Route)

#### 3.1 Select Nearest Available Ambulance

1. Query all ambulances with `status = "AVAILABLE"`
2. Calculate distance from accident to each ambulance using `distanceKm()`
3. Select nearest ambulance
4. **Atomic reservation:** Updates ambulance to `"BUSY"` only if still `AVAILABLE`
5. Retries if ambulance was taken by concurrent request

#### 3.2 Select Best Hospital

Uses `selectBestHospital(accident)` algorithm:
- Factors: **proximity** + **bed availability**
- Scoring: `score = distance - (beds × 0.01)`
- **Safe decrement:** Only decrements beds if `beds > 0` (prevents negatives)

#### 3.3 Generate Navigation Route

Calls `getRoute()` from routing service:
- **From:** Ambulance current location
- **To:** Selected hospital location
- **Provider:** OSRM (public routing API)
- **Fallback:** Straight-line distance if OSRM unavailable

**Route Data:**
```javascript
{
  provider: "OSRM",
  distanceKm: 3.45,
  durationSec: 420,
  geometry: { type: "LineString", coordinates: [...] }
}
```

#### 3.4 Create Dispatch Record

Database transaction creates `Dispatch` with:
- `accidentId` (unique)
- `ambulanceId`
- `hospitalId`
- `routeProvider`, `routeDistanceKm`, `routeDurationSec`, `routeGeometry`
- Timestamps

---

### 4️⃣ Real-time Updates Broadcasted

**Socket.IO Events Emitted:**

| Event | Payload | Purpose |
|-------|---------|---------|
| `EMERGENCY_STARTED` | `{ accidentId, dispatchId, timestamp }` | Emergency initiated |
| `AMBULANCE_ASSIGNED` | `{ accidentId, ambulanceId, hospitalId, route }` | Assignment complete with route |

**Dashboard/Control Room Actions:**
- Display assigned ambulance and hospital
- Render route on map
- Start listening for GPS updates

---

### 5️⃣ Ambulance En-Route → Green Corridor Activation

**Caller:** Ambulance device/driver app  
**Endpoint:** `POST /api/ambulance-status`

**Request (continuous GPS updates every 1-5 seconds):**
```json
{
  "ambulanceId": "uuid",
  "status": "EN_ROUTE",
  "latitude": 28.6140,
  "longitude": 77.2091
}
```

**Backend Actions:**

1. **Update Ambulance:**
   - `status` → normalized to uppercase
   - `latitude`, `longitude` → updated (only if provided)

2. **Emit Real-time Events:**
   ```javascript
   AMBULANCE_STATUS_UPDATE: { ambulanceId, status }
   AMBULANCE_LOCATION_UPDATE: { ambulanceId, latitude, longitude, status, timestamp }
   ```

3. **Activate Green Corridor:**
   - Calls `activeGreenCorridor(ambulance)`
   - Loads all traffic signals from database
   - Calculates distance to each signal
   - If within **activation radius (0.3 km)**:
     - Updates signal state to `"GREEN"` (atomic, skips if already green)
     - Emits `SIGNAL_GREEN` event: `{ junctionId, state: "GREEN" }`

**Result:** Green corridor "moves" with ambulance as GPS updates continue

---

### 6️⃣ Arrival & Completion

**Caller:** Ambulance device/driver app  
**Endpoint:** `POST /api/ambulance-status`

**Request:**
```json
{
  "ambulanceId": "uuid",
  "status": "ARRIVED"
}
```

**Backend Actions:**

1. Update ambulance status to `"ARRIVED"`
2. Emit `AMBULANCE_STATUS_UPDATE`
3. **Reset all traffic signals:**
   - Calls `resetSignals()`
   - Sets all non-NORMAL signals back to `"NORMAL"`
   - Emits `SIGNAL_RESET` event: `{ state: "NORMAL" }`

**Response cycle complete.**

---

## 📡 API Endpoints

### Accident Management

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/accidents` | Create accident (triggers auto-dispatch) |

### Ambulance Management

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/ambulances` | Register new ambulance |
| `POST` | `/api/ambulance-status` | Update ambulance status + GPS (flow endpoint) |
| `PUT` | `/api/ambulances/status` | Alternative status update endpoint |

### Manual Dispatch

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/dispatch` | Manually create dispatch for accident |

---

## 🔌 Socket.IO Events

### Events Emitted by Backend

| Event | When | Payload |
|-------|------|---------|
| `new_accident` | Accident detected | `{ id, latitude, longitude, severity, ... }` |
| `EMERGENCY_STARTED` | Dispatch created | `{ accidentId, dispatchId, timestamp }` |
| `AMBULANCE_ASSIGNED` | Resources assigned | `{ accidentId, ambulanceId, hospitalId, route }` |
| `AMBULANCE_STATUS_UPDATE` | Status changed | `{ ambulanceId, status }` |
| `AMBULANCE_LOCATION_UPDATE` | GPS update | `{ ambulanceId, latitude, longitude, status, timestamp }` |
| `SIGNAL_GREEN` | Signal activated | `{ junctionId, state: "GREEN" }` |
| `SIGNAL_RESET` | Signals reset | `{ state: "NORMAL" }` |

---

## 🔐 Concurrency Safety

### Atomic Operations
- **Ambulance reservation:** Uses `updateMany` with condition `status = "AVAILABLE"`
- **Hospital bed decrement:** Only decrements if `beds > 0`
- **Idempotent dispatch:** Returns existing if `accidentId` already dispatched
- **Retry logic:** Automatically retries on race conditions (max 3 attempts)

---

## Deploy the backend on Render

Create a PostgreSQL database in the Render dashboard (or use another hosted PostgreSQL database). Copy its connection URL into the backend service's DATABASE_URL environment variable.

For a Render-hosted backend, use the database's Internal Database URL when both services are in the same Render workspace and region. The public External Database URL requires TLS. The runtime enables verified TLS for Render external hostnames unless a connection SSL mode is already set.

Connect this GitHub repository to a Render Blueprint using render.yaml, or create a Node Web Service with these settings.

| Setting | Value |
| --- | --- |
| Root directory | backend |
| Runtime | Node 24.13.1 |
| Build command | npm ci --include=dev && npm run db:generate |
| Start command | npm run db:migrate && npm start |
| Health check | /health/ready |

Set NODE_ENV=production, provide DATABASE_URL and FRONTEND_URLS, and generate a random JWT_SECRET of at least 32 characters. FRONTEND_URLS is a comma-separated list of the actual HTTPS frontend origins, with no trailing slash. If the frontend is not yet deployed, enter its planned HTTPS origin and update it later. Render supplies PORT automatically.

Set AI_API_URL and AI_SERVICE_URL to the deployed Python model service URL when available. Until then, SOS reports go to manual review. Set OSRM_BASE_URL to a reachable routing service for road routes.

A new database needs operator and vehicle data before login or dispatch can work. For an isolated academic demo database, run the existing Pune seed from your local backend directory against the hosted database's external connection URL with NODE_ENV=development and a private SEED_PASSWORD of at least 12 characters. The seed updates existing sample accounts, so use an empty demo database. Do not use local default credentials for a public deployment.

Once deployment succeeds, open the Render service URL with /health/ready appended. Configure the frontend's VITE_API_URL and VITE_SOCKET_URL to the backend HTTPS origin and rebuild the frontend.

The free web service can sleep and its local upload files are lost on restarts. Use a persistent disk or external storage for retained incident evidence. Check the Render database plan's expiration and retention terms before storing data.

See [Render's Express deployment guide](https://render.com/docs/deploy-node-express-app) and [free-tier limits](https://render.com/docs/free).

### Frontend routing on Render

For an existing static site, open **Settings > Redirects/Rewrites** and add a Rewrite from `/*` to `/index.html`. The production build also emits HTML entry pages for all known application routes, including /login and /admin/login, so those routes can be opened directly or refreshed. Use `npm run build` and publish `dist` from the frontend directory.

Hosted reviewer links and sample password appear on the academic demo homepage. Admin sign-in is at https://emerge-ai.onrender.com/admin/login.

## Citizen and operator workflow

This is an academic simulation. It does not contact public emergency services.

Open [the citizen page](http://localhost:8080) to report an incident without an account. Use [team sign-in](http://localhost:8080/login) for vehicles and hospitals or [admin sign-in](http://localhost:8080/admin/login) to review reports. The [workflow and test guide](RESPONSE_WORKFLOW.md) covers dispatch policy, access controls, status transitions and integration tests.

Press **SOS**, allow location access and select a report type. Choose **Take photo** for the live camera or **Upload from gallery** for an existing image. Preview, retake or replace the photo before pressing **Send photo and location**.

### Local reviewer logins

Run `node dev.cjs` and open [the homepage](http://localhost:8080). The **Reviewer logins** panel appears beside the SOS section on desktop and below it on smaller screens. It appears locally and on the hosted academic demo at https://emerge-ai.onrender.com/. Other demo deployments can enable it with VITE_REVIEWER_MODE=true.

Select a role in the panel to open the corresponding form. Use the vehicle registration for ambulance, fire brigade and police accounts, or the hospital name for a hospital account. Administrators use their operator ID at [http://localhost:8080/admin/login](http://localhost:8080/admin/login).

The local panel defaults to the seed-operators.js password. The hosted demo uses EmergeDemo@2026 for the Pune seed accounts. If needed, override the public demo password with VITE_REVIEWER_PASSWORD at build time. Existing accounts may have different passwords. If you used the Pune seed, use the password configured when seeding. Keep real passwords out of the repository.

### Existing installations

Upgrading an existing installation requires the new SOS migration. Run `npm run db:migrate --prefix backend` and `npm run db:generate --prefix backend` before restarting the services.

## Getting Started

### Run all three services on Windows

After the one-time setup below, start PostgreSQL and run this command from the project root in PowerShell.

```powershell
node dev.cjs
```

The [launcher](dev.cjs) waits for the [backend database check](http://localhost:5000/health/ready) to pass before starting the AI server and frontend. Once the [model health check](http://127.0.0.1:8000/health) and frontend respond, open [EMERGE-AI](http://localhost:8080).

Press **Ctrl+C** to stop all three services. PostgreSQL stays running. To verify startup and exit automatically, run `node dev.cjs --check` with the services stopped.

### One-time setup

Use Node.js 24 with npm, PostgreSQL and Python 3.12. Run these commands from the project root.

```powershell
npm ci --prefix backend
npm ci --prefix frontend
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
```

In `backend/.env`, set `DATABASE_URL` for your local PostgreSQL database and `JWT_SECRET` to at least 32 random characters. If the secret is missing or too short, the launcher generates a temporary secret when `NODE_ENV` is unset or set to `development`. You will need to sign in again after each restart.

With PostgreSQL running, apply the migrations and generate the Prisma client.

```powershell
npm run db:migrate --prefix backend
npm run db:generate --prefix backend
```

The launcher defaults to `%LOCALAPPDATA%\Programs\Python\Python312\python.exe`. To use another interpreter, set `$env:EMERGE_PYTHON` to its full path in the same PowerShell session before launching. If the model dependencies are missing, install them with the selected interpreter.

```powershell
$python = "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe"
if ($env:EMERGE_PYTHON) { $python = $env:EMERGE_PYTHON }
& $python -m pip install -r model/inference/api_requirements.txt tensorflow
```

For backend-only development, run `npm start --prefix backend` with a configured JWT secret.

### Environment Variables

```env
DATABASE_URL="postgresql://user:password@localhost:5432/emerge_ai"
PORT=5000
OSRM_BASE_URL="http://router.project-osrm.org"
```

---

## 📊 Database Schema

### Core Models
- **Accident** - accident events with location and metadata
- **Ambulance** - ambulance fleet with status and location
- **Hospital** - hospitals with bed availability
- **Dispatch** - dispatch records linking accident → ambulance → hospital with route
- **TrafficSignal** - traffic signal locations and states

---

## 🎯 Key Features Checklist

- ✅ Automatic dispatch after accident creation
- ✅ Nearest ambulance selection + best hospital selection
- ✅ Automatic route generation stored in dispatch + sent via Socket.IO
- ✅ Real-time GPS tracking via Socket.IO
- ✅ Automatic green corridor activation on EN_ROUTE GPS updates
- ✅ Concurrent-safe resource reservation (no double-booking)
- ✅ Idempotent operations (safe retries)
- ✅ Reset on ARRIVED

---

## 📝 License


---

## 👥 Contributors


