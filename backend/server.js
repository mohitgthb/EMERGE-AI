require("dotenv").config({ quiet: true });
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const { origins } = require("./config/runtime");
const { authenticate, requireRole } = require("./middleware/auth");
const socket = require("./socket");
const http = require("node:http");
const path = require("node:path");
const app = express();
if (process.env.RENDER === "true") app.set("trust proxy", 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: "same-site" } }));
app.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.headers.origin && !origins.includes(req.headers.origin)) {
    return res.status(403).json({ message: "Origin denied" });
  }
  next();
});
app.use(cors({ origin: origins, credentials: true }));
app.use(express.json({ limit: "100kb" }));
app.use(require("cookie-parser")());
const prisma = require("./config/db");
const accidentRoutes = require("./routes/accident.routes");
const dispatchRoutes = require("./routes/dispatch.routes");
const ambulanceRoutes = require("./routes/ambulance.routes");
const ambulanceStatusRoutes = require("./routes/ambulanceStatus.routes");
const hospitalRoutes = require("./routes/hospital.routes");
const signalRoutes = require("./routes/signal.routes");
const sosRoutes = require("./routes/sos.routes");
const videoDetectionRoutes = require("./routes/videoDetection.routes");
const aiRoutes = require("./routes/ai.routes");
const cameraRoutes = require("./routes/camera.routes");
const detectionRoutes = require("./routes/detection.routes");
const fireRoutes = require("./routes/fire.routes");
const fireBrigadeRoutes = require("./routes/fireBrigade.routes");
const policeRoutes = require("./routes/police.routes");
const emergencyQueueRoutes = require("./routes/emergencyQueue.routes");
const authRoutes = require("./routes/auth.routes");
const demoRoutes = require("./routes/demo.routes");
const predictiveRoutes = require("./routes/predictive.routes");
const vehicleCrashRoutes = require("./routes/vehicleCrash.routes");
const { startPeriodicRecalc } = require("./services/predictiveReadinessService");

const server = http.createServer(app);
socket.init(server);

async function ping() {
  await prisma.$queryRaw`SELECT 1`;
}
app.get("/health/live", (_, res) => res.json({ status: "ok" }));
app.get("/health/ready", async (_, res) => {
  try {
    await ping();
    res.json({ status: "ready" });
  } catch {
    res.status(503).json({ status: "unavailable" });
  }
});

function limit(max) {
  return rateLimit({ windowMs: 60000, limit: max, standardHeaders: true, legacyHeaders: false,
    message: { message: "Too many requests. Please try again later." } });
}
app.use(["/api/auth/login", "/api/auth/hospital-login", "/api/auth/vehicle-login"], limit(10));
app.use("/api/auth", authRoutes);
app.post(["/api/sos", "/api/sos/verify"], limit(12));
const responses = require("./routes/response");
app.post(["/api/sos","/api/sos/verify"], require("./middleware/upload"), responses.report);
app.use("/api/sos", authenticate, requireRole("ADMIN"), sosRoutes);
app.use("/api", authenticate);
app.use("/api/responses", responses.router);
app.use("/uploads", authenticate, requireRole("ADMIN"), express.static(path.join(__dirname, "uploads")));
const admin = requireRole("ADMIN");
app.use("/api", admin);
app.use(["/api/demo", "/api/cameras", "/api/ai", "/api/video-detection"], admin);
app.post(["/api/ambulances", "/api/hospitals", "/api/police", "/api/fire-brigades", "/api/signals", "/api/predictive/density"], admin);
function ownUnit(role, id) {
  return (req, res, next) => {
    const op = req.operator;
    if (op.role === "ADMIN" || (op.role === role && op.vehicleId && op.vehicleId === id(req))) return next();
    return res.status(403).json({ message: "Unit assignment required" });
  };
}
app.use(["/api/ambulance-status", "/api/ambulances/status"], ownUnit("AMBULANCE", req => req.body?.ambulanceId));
app.put("/api/fire-brigades/:id/status", ownUnit("FIRE_BRIGADE", req => req.params.id));
app.put("/api/police/:id/status", ownUnit("POLICE", req => req.params.id));
app.use("/api/accidents", accidentRoutes);
app.use("/api/dispatch", dispatchRoutes);
app.use("/api/ambulances", ambulanceRoutes);
app.use("/api/ambulance-status", ambulanceStatusRoutes);
app.use("/api/hospitals", hospitalRoutes);
app.use("/api/signals", signalRoutes);

app.use("/api/video-detection", videoDetectionRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/cameras", cameraRoutes);
app.use("/api/detections", detectionRoutes);
app.use("/api/fire", fireRoutes);
app.use("/api/fire-brigades", fireBrigadeRoutes);
app.use("/api/police", policeRoutes);
app.use("/api/emergency-queue", emergencyQueueRoutes);
app.use("/api/demo", demoRoutes);
app.use("/api/predictive", predictiveRoutes);
app.use("/api/vehicle", vehicleCrashRoutes);

app.use((_req, res) => res.status(404).json({ message: "Not found" }));
app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.code === "LIMIT_FILE_SIZE" ? 413 :
    err.name === "MulterError" ? 400 : err.status || 500;
  res.status(status).json({ message: status >= 500 ? "Internal error" : "Invalid request" });
});

async function start() {
  await ping();
  setInterval(require("./services/response").drain, 30000).unref();
  server.listen(process.env.PORT || 5000, "0.0.0.0", () => {
    console.log("EMERGE-AI API listening", server.address().port);
    startPeriodicRecalc();
  });
}
function shutdown() {
  require("./services/predictiveReadinessService").stopPeriodicRecalc();
  setTimeout(() => process.exit(1), 10000).unref();
  socket.getIO().close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}
if (require.main === module) {
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  start().catch((error) => {
    // Keep the diagnostic useful without logging credentials or connection URLs.
    const url = new URL(process.env.DATABASE_URL);
    let detail = String(error.message || error).replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[database URL]");
    const passwords = [url.password, decodeURIComponent(url.password)].filter(Boolean);
    for (const password of passwords) detail = detail.split(password).join("[redacted]");
    console.error("Database startup check failed", error.code || error.name, detail);
    process.exit(1);
  });
}
module.exports = server;
