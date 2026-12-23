# Response workflow

## Reporting

Start PostgreSQL and run `node dev.cjs` from the repository root after completing the README setup. Allow geolocation on localhost or HTTPS. Press SOS, choose a report type and submit a JPEG, PNG or WebP image up to 5 MB. Choose **Take photo** to use the camera or **Upload from gallery** to select a file without camera permission. Preview or replace the photo before sending. The browser attempts to compress photos larger than 5 MB. The site is a simulation.

The public POST endpoints `/api/sos` and `/api/sos/verify` accept multipart fields `latitude`, `longitude`, `emergencyType` and `emergencyImage`. They return a reference, confidence when available, duplicate flag and status at submission. Keep the reference. A pending report has no confirmed dispatch. A queued report can have partial assignments. Dispatched means all required services have assignments. It does not mean a vehicle has arrived.

The API limits reports to 12 per minute per IP. Identical image bytes within 0.001 degrees on each axis and two minutes reuse the previous reference. Different photos of the same scene can still require review.

## Decisions and resources

The existing Python /analyze service supports accident detection. Automatic approval requires a matching positive classification with confidence of at least 0.80. Other reports, including classifier outages, go to the administrator dashboard for review. No patient details are inferred. Inspect the image before selecting a service or rejecting a report.

| Decision | Requested resources |
| --- | --- |
| ACCIDENT or MEDICAL | Ambulance and a hospital bed |
| FIRE | Fire brigade |
| SAFETY | Police |
| MULTI | Ambulance, hospital bed, fire brigade and police |

For an academic multi-agency demonstration set `SOS_MULTI_AGENCY=true` in backend/.env and restart. This expands automatically confirmed accidents to MULTI. The service policy is in backend/services/response.js. Each service uses the SOS ID in the corresponding incident record. The nearest five available candidates per category are ranked by OSRM time when all estimates are available. The fallback uses geographical distance without inventing an ETA. Hospital selection checks proximity and positive bed count. Specialty and equipment matching are not modeled.

The server reserves units and beds transactionally. Missing resources are retried every 30 seconds. Reassign marks an assigned or en-route unit unavailable. The administrator can restore that unit after checking readiness. A hospital can update available capacity. Completing handover frees the vehicle while the occupied bed stays deducted.

## Operator access

Use the vehicle registration and password for the selected service, or the hospital name and password. Administrators use their operator ID. The shared response board reads scoped assignments from /api/responses. Fleet-wide legacy endpoints and uploaded evidence are restricted to administrators. Socket.IO checks credentials and joins server-selected rooms. Response notifications trigger a scoped refresh on updates and reconnect.

- Ambulance crews progress from ASSIGNED through EN_ROUTE, ON_SCENE, TRANSPORTING and AT_HOSPITAL. The destination hospital confirms handover to complete the assignment. Administrators can also confirm.
- Fire and police crews proceed from ASSIGNED through EN_ROUTE and ON_SCENE to COMPLETED.
- Share GPS transmits browser coordinates with permission. Recorded coordinates may be stale. Active demo movements are labeled separately and reject GPS writes. Navigation links open an external map only when clicked.
- The administrator can inspect the queue, fleet map, hospital capacity, operator accounts and assignments. Map filters control incident and vehicle markers. Route durations are estimates made at assignment.

## Build and test on Windows

Use a local test database with permission to create schemas. Each integration suite replays migrations in its own randomly named schema and removes that schema afterward. The tests use local fixtures and force the routing fallback. For the optional real model test, run the model on 127.0.0.1 port 8000 before testing. The model may save a sample evidence image.

```powershell
npm.cmd run build --prefix frontend
npm.cmd test --prefix frontend
.\frontend\node_modules\.bin\tsc.cmd -p frontend/tsconfig.app.json --noEmit
$env:INTEGRATION='1'
$env:RESPONSE_TEST='1'
# Optional with the model running
$env:LIVE_MODEL='1'
npm.cmd test --prefix backend
```

These tests do not validate real-world medical decisions, live routing accuracy or physical device GPS behavior.
